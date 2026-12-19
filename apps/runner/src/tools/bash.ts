/**
 * `bash` 工具：在本机用 bash 执行一条命令，工作目录是用户主目录，返回合在一起的标准输出和标准错误。
 * runner 里只有名单上的文件能起子进程（`.oxlintrc.json` 里 runner 的 `no-restricted-imports`），这里是其中之一。
 */
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { OUTPUT_LIMIT, type ToolDef, truncate } from "./shared.ts";

/** `bash` 工具。退出码不为 0、超时、被停止时失败，错误信息里带着输出和原因。 */
export const bashTool: ToolDef = {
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
