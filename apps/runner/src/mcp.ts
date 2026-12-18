/**
 * D5 连接（MCP）：`mcp` 工具（`add`、`list`、`update`、`remove`、`enable`、`disable`、`reconnect`、`request_secret`，都经 `call` 请 server 执行），
 * 和 `job.mcpTools` 里的每个连接工具（调用时发 `mcp_tool` 的 `call`，结果可能带图片）。系统提示词里说明凭证要写成 `${secret:NAME}`，
 * 绝不让成员把密钥发在对话里。
 */
import type { Feature } from "./features.ts";

/** 连接这条功能。 */
export const mcpFeature: Feature = {
  // shortcut: D5 在这里加上 `mcp` 工具、`job.mcpTools` 生成的工具和系统提示词里的说明。
};
