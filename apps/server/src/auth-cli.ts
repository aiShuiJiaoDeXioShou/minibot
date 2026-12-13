/**
 * 终端命令 `minibot auth …`（PRD M-7）：转给 pi 自己的 `auth` 命令，作为网页登录的备用。
 *
 * 调用的是 pi-coding-agent 导出的 `main`，也就是 `pi` 命令本身，不起子进程；pi 不打进 bundle，运行时从发布包的依赖里加载。
 * 凭证目录用环境变量 `PI_CODING_AGENT_DIR` 指到 `<数据目录>/pi`，和 `llm.ts` 里 server 读的是同一个目录，
 * 不碰这台机器上 pi 自己的 `~/.pi`。登录过程中的提示是 pi 输出的英文原文。
 */
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { main } from "@earendil-works/pi-coding-agent";

// 和 llm.ts 里的数据目录是同一个算法。
const piDir = resolve(process.env.MINIBOT_HOME ?? join(homedir(), ".minibot"), "pi");

const usage = `用法：
  minibot auth login <provider> [--api-key] [--no-browser]   用账号登录，或保存 API key
  minibot auth logout <provider>                             删除保存的凭证
  minibot auth check --provider <provider>                   检查凭证能不能用

provider 的名字和 pi 的一样（如 opencode-go、anthropic），写错时会列出全部名字。
凭证保存在 ${join(piDir, "auth.json")}，只给 minibot 的 server 用。`;

/**
 * 执行 `minibot auth` 后面的命令。结果和提示打印到终端，失败时设置 `process.exitCode`，不抛错。
 * @param args `auth` 后面的参数，原样交给 pi 的 `auth` 命令
 */
export async function runAuth(args: string[]): Promise<void> {
  if (args.length === 0 || args[0] === "help" || args.includes("--help") || args.includes("-h"))
    return console.log(usage);
  // pi 的这个参数会把凭证目录改到别处，这里不允许。
  if (args.includes("--agent-dir")) {
    console.error("minibot auth 不支持 --agent-dir：凭证目录固定在 minibot 的数据目录里。");
    process.exitCode = 1;
    return;
  }
  process.env.PI_CODING_AGENT_DIR = piDir;
  // 第一个参数固定是 auth：pi 的 main 只有在这时才不会进入它自己的对话界面。
  await main(["auth", ...args]);
}
