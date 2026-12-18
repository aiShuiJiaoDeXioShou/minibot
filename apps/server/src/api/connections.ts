/**
 * 连接（MCP）的接口（D5）：`GET /connections` 只读列出（不带凭证的值），`PUT /connections/:id/secrets/:name` 成员填凭证
 * （连接上唯一的写接口）。`mcp` 工具和连接工具的调用走 `call`，处理函数和与 MCP 服务的连接在 `../connections.ts`。
 */
import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./http.ts";

/** 连接的接口，挂在 `/api` 下。 */
export function connectionsApi(_deps: ApiDeps) {
  // shortcut: D5 在这里实现这两个接口。
  return new Hono<ApiEnv>();
}
