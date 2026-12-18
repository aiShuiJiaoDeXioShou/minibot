/**
 * Bot 的四个工具：`bash`、`read`、`write`、`edit`，以 runner 的系统用户身份直接操作本机。
 *
 * 这里不依赖 pi：每个工具是名称、说明、参数的 JSON Schema 和一个执行函数，由 `pi.ts` 包装成 pi 的工具。
 * 执行函数成功时返回给模型的文字，失败时抛错（错误信息就是给模型看的内容）。参数已经由 pi 按 Schema 校验过。
 * 相对路径一律相对于用户主目录，不用 `process.chdir`：同一进程里并发的多个任务共用一个工作目录。
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";

/** 工具结果里除了文字还带图片时用它（连接工具可能返回图片）。`data` 是 base64。 */
type ToolOutput = { text: string; images?: { mime: string; data: string }[] };

/**
 * 一个工具的定义。`execute` 的参数已按 `parameters` 校验过；返回文字，或者文字加图片。
 * `toolCallId` 是这次工具调用的 id（和事件里的 `tool_start.id` 相同），要把结果和这次调用对上时用（如 `deliver`）。
 */
export type ToolDef = {
  name: string;
  description: string;
  parameters: object;
  execute(
    params: Record<string, unknown>,
    signal?: AbortSignal,
    toolCallId?: string,
  ): Promise<string | ToolOutput>;
};

// 单次工具输出给模型的上限（字符数）。超出时保留开头和结尾。
const OUTPUT_LIMIT = 30_000;

/**
 * 截断过长的文字，保留开头三分之一和结尾三分之二，中间注明省略了多少。
 * @param limit 结果的大致上限（按字符数计）
 */
export function truncate(text: string, limit = OUTPUT_LIMIT): string {
  if (text.length <= limit) return text;
  const head = Math.floor(limit / 3);
  const tail = limit - head;
  return `${text.slice(0, head)}\n…（省略 ${text.length - limit} 个字符）…\n${text.slice(-tail)}`;
}

const resolvePath = (p: string) => resolve(homedir(), p.replace(/^~(?=$|\/)/, homedir()));

// 每个文件上排着的最后一次 write / edit。pi 默认并行执行同一批工具调用，模型又常对同一个文件一次发出几个 edit：
// 不排队的话它们读到的都是改之前的内容，后写的盖掉先写的。进程里的任务共用这张表，跑完的从表里删掉。
const fileQueues = new Map<string, Promise<unknown>>();

// 等这个文件上之前的 write / edit 都结束（成功或失败）后再执行 `work`。
function queued<T>(path: string, work: () => Promise<T>): Promise<T> {
  const run = (fileQueues.get(path) ?? Promise.resolve()).then(work, work);
  const settled = run.catch(() => {});
  fileQueues.set(path, settled);
  void settled.then(() => {
    if (fileQueues.get(path) === settled) fileQueues.delete(path);
  });
  return run;
}

const bash: ToolDef = {
  name: "bash",
  description:
    "在本机用 bash 执行一条命令，工作目录是用户主目录。返回标准输出和标准错误（合在一起，过长时只保留开头和结尾）。退出码不为 0 时算失败。",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "要执行的命令" },
      timeout: { type: "number", description: "超时秒数，不填则不限时" },
    },
    required: ["command"],
  },
  execute: (params, signal) =>
    new Promise((done, fail) => {
      // detached 让命令自成一个进程组，停止时能连同它启动的子进程一起结束。
      const child = spawn("bash", ["-lc", String(params.command)], {
        cwd: homedir(),
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      // 只在内存里留开头和最近的输出，命令输出再多也不会占满内存。
      let head = "";
      let tail = "";
      let dropped = 0;
      const collect = (chunk: Buffer) => {
        const s = chunk.toString();
        if (head.length < OUTPUT_LIMIT / 3) return void (head += s);
        tail += s;
        if (tail.length > OUTPUT_LIMIT) {
          dropped += tail.length - OUTPUT_LIMIT;
          tail = tail.slice(-OUTPUT_LIMIT);
        }
      };
      child.stdout.on("data", collect);
      child.stderr.on("data", collect);
      let reason = "";
      const kill = (why: string) => {
        reason = why;
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {
          // 进程组已经退出
        }
      };
      const onAbort = () => kill("已停止");
      signal?.addEventListener("abort", onAbort, { once: true });
      const timeout = Number(params.timeout);
      const timer =
        timeout > 0 ? setTimeout(() => kill(`超时（${timeout} 秒）`), timeout * 1000) : undefined;
      child.on("error", (error) => fail(error));
      child.on("close", (code) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        const omitted = dropped ? `\n…（省略 ${dropped} 个字符）…\n` : "";
        const output = truncate(head + omitted + tail) || "（没有输出）";
        if (reason) return fail(new Error(`${output}\n\n命令${reason}`));
        if (code !== 0) return fail(new Error(`${output}\n\n退出码 ${code}`));
        done(output);
      });
    }),
};

const read: ToolDef = {
  name: "read",
  description: "读取文本文件。可以用 offset（从 1 开始的行号）和 limit 分段读大文件。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径，相对路径相对于用户主目录" },
      offset: { type: "number", description: "从第几行开始，默认 1" },
      limit: { type: "number", description: "最多读多少行，默认 2000" },
    },
    required: ["path"],
  },
  async execute(params) {
    const lines = (await readFile(resolvePath(String(params.path)), "utf8")).split("\n");
    const start = Math.max(1, Number(params.offset ?? 1));
    const end = Math.min(lines.length, start - 1 + Number(params.limit ?? 2000));
    const body = truncate(lines.slice(start - 1, end).join("\n"));
    if (start === 1 && end === lines.length) return body;
    return `${body}\n\n（共 ${lines.length} 行，以上是第 ${start}–${end} 行）`;
  },
};

const write: ToolDef = {
  name: "write",
  description: "写入文件，整个覆盖。目录不存在时自动创建。只改一部分时用 edit。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径，相对路径相对于用户主目录" },
      content: { type: "string", description: "文件的全部内容" },
    },
    required: ["path", "content"],
  },
  async execute(params) {
    const path = resolvePath(String(params.path));
    return queued(path, async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, String(params.content));
      return `已写入 ${path}`;
    });
  },
};

const edit: ToolDef = {
  name: "edit",
  description:
    "把文件里的一段文字替换成另一段。oldText 必须和文件内容逐字一致，并且在文件里只出现一次；不唯一时多带几行上下文。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径，相对路径相对于用户主目录" },
      oldText: { type: "string", description: "要替换的原文" },
      newText: { type: "string", description: "替换后的内容" },
    },
    required: ["path", "oldText", "newText"],
  },
  execute(params) {
    const path = resolvePath(String(params.path));
    const oldText = String(params.oldText);
    return queued(path, async () => {
      const text = await readFile(path, "utf8");
      const count = oldText ? text.split(oldText).length - 1 : 0;
      if (count === 0) throw new Error(`${path} 里没有找到 oldText，先用 read 看一下当前内容`);
      if (count > 1)
        throw new Error(`oldText 在 ${path} 里出现了 ${count} 次，多带几行上下文让它唯一`);
      // 用函数作替换值，newText 里的 `$&` 之类不会被当成替换模式。
      await writeFile(
        path,
        text.replace(oldText, () => String(params.newText)),
      );
      return `已修改 ${path}`;
    });
  },
};

/** 每个任务都用这四个工具。工具本身没有状态，多个任务共用同一组定义。 */
export const tools: ToolDef[] = [bash, read, write, edit];
