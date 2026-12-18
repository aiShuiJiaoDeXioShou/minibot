/**
 * 未读（D3）：`POST /chats/:id/read` 标记已读，成功后给这个成员的全部连接发 `read` 事件。
 * 对话列表里每条对话的未读状态由 `chats.ts` 的 `GET /chats` 带出（读的是 `chat_reads` 表）。
 */
import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./http.ts";

/** 标记已读的接口，挂在 `/api` 下。 */
export function readsApi(_deps: ApiDeps) {
  // shortcut: D3 在这里实现 `POST /chats/:id/read`。
  return new Hono<ApiEnv>();
}
