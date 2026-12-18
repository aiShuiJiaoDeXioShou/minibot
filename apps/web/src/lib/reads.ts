/**
 * 未读（D3）在请求缓存里怎么变：收到 `read` 事件时改对话列表里那条对话的 `readAt` 和 `unread`；收到别人的新消息时把那条对话标成未读。
 * 不依赖 React，由 `events.ts` 调用（同目录引用，`node --test` 能直接跑）。
 */
import type { Message, ServerEvent } from "@minibot/protocol/api";
import type { EventCache } from "./events.ts";

/** 收到 `read` 事件：当前成员在某个浏览器里把一条对话读到了 `readAt`。 */
export function applyRead(
  _cache: EventCache,
  _event: Extract<ServerEvent, { type: "read" }>,
): void {
  // shortcut: D3 改 `keys.chats` 里那条对话的 `readAt` 和 `unread`。
}

/** 收到一条新消息：不是当前成员自己发的就把那条对话标成未读（正在看、滚动在底部的对话由页面随后标记已读）。 */
export function markUnread(_cache: EventCache, _message: Message): void {
  // shortcut: D3 按当前成员的 id 判断后改 `keys.chats`。
}
