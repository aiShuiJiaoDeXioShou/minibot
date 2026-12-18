/**
 * 连接（MCP，D5）：`mcp` 工具的处理函数、server 和各个 MCP 服务之间的连接（远程的 HTTP，或者在 server 这台机器上运行的命令）、
 * 连接工具的调用（`mcp_tool`）、凭证的展开和凭证卡片，以及任务下发时这个 Bot 能用的工具清单。接口在 `api/connections.ts`。
 */
import type { JobMcpTool } from "@minibot/protocol";
import type { Db } from "./db.ts";

/**
 * 这个 Bot 这次任务能用的连接工具，放进 `job.mcpTools`：团队共享的加它自己的、已连上的连接提供的工具，同名的连接只留它自己的。
 * 工具名按 `@minibot/protocol` 的 `mcpToolName` 生成。
 * @param botId 被唤醒的 Bot
 */
export async function jobMcpTools(_db: Db, _botId: string): Promise<JobMcpTool[]> {
  // shortcut: D5 从已连上的连接里取。
  return [];
}
