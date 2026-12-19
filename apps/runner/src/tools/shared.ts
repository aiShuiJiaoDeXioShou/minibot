/**
 * 工具共用的零件：工具的定义 `ToolDef`（四个基本工具和各功能的工具都按它写），截断过长的输出，解析模型给的路径，
 * 同一个文件上的 `write`、`edit` 排队执行。
 *
 * 这里不依赖 pi：每个工具是名称、说明、参数的 JSON Schema 和一个执行函数，由 `jobs/pi.ts` 包装成 pi 的工具。
 * 执行函数成功时返回给模型的文字，失败时抛错（错误信息就是给模型看的内容）。参数已经由 pi 按 Schema 校验过。
 * 相对路径一律相对于用户主目录，不用 `process.chdir`：同一进程里并发的多个任务共用一个工作目录。
 */
import { homedir } from "node:os";
import { resolve } from "node:path";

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

/** 单次工具输出给模型的上限（字符数）。超出时保留开头和结尾。 */
export const OUTPUT_LIMIT = 30_000;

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

/** 模型给的文件路径换成绝对路径：相对路径相对于用户主目录，开头的 `~` 是用户主目录。 */
export const resolvePath = (p: string) => resolve(homedir(), p.replace(/^~(?=$|\/)/, homedir()));

// 每个文件上排着的最后一次 write / edit。pi 默认并行执行同一批工具调用，模型又常对同一个文件一次发出几个 edit：
// 不排队的话它们读到的都是改之前的内容，后写的盖掉先写的。进程里的任务共用这张表，跑完的从表里删掉。
const fileQueues = new Map<string, Promise<unknown>>();

/** 等这个文件上之前的 write / edit 都结束（成功或失败）后再执行 `work`，结果和 `work` 的一样。 */
export function queued<T>(path: string, work: () => Promise<T>): Promise<T> {
  const run = (fileQueues.get(path) ?? Promise.resolve()).then(work, work);
  const settled = run.catch(() => {});
  fileQueues.set(path, settled);
  void settled.then(() => {
    if (fileQueues.get(path) === settled) fileQueues.delete(path);
  });
  return run;
}
