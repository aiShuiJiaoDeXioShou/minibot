/**
 * 操作日志：每个 Bot 一份 `bots/<botId>/oplog.jsonl`，每次 `bash`、`write`、`edit` 执行结束追加一行。
 * 由 runner 记录，不依赖 Bot 自己记；本机其他 Bot 回滚时会来读它。
 */
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { botDir } from "./home.ts";

const LOGGED = new Set(["bash", "write", "edit"]);

/**
 * 记录一次工具调用。不是 `bash`、`write`、`edit` 时什么都不做。
 * @param args 模型给的工具参数，`bash` 取 `command`，其余取 `path`
 */
export async function appendOplog(
  botId: string,
  sessionId: string,
  tool: string,
  args: unknown,
  ok: boolean,
) {
  if (!LOGGED.has(tool)) return;
  const a = (args ?? {}) as { command?: unknown; path?: unknown };
  const entry = {
    ts: new Date().toISOString(),
    session: sessionId,
    tool,
    ...(tool === "bash" ? { command: a.command } : { path: a.path }),
    ok,
  };
  await mkdir(botDir(botId), { recursive: true });
  await appendFile(join(botDir(botId), "oplog.jsonl"), `${JSON.stringify(entry)}\n`);
}
