/**
 * 对话：Bot 自己的对话和群聊、每个成员的已读状态（D3），以及建群聊、删群聊、标记已读的请求和响应。
 * 对话里的消息在 `messages.ts`。
 */

/**
 * 一条对话里当前成员读到哪里（D3）。每个成员各有一份，接口按发请求的成员给。
 * - `readAt`：读到的那条消息的时间；从没读过时没有。
 * - `unread`：这条对话里有没有排在 `readAt` 之后、不是自己发的消息（别人发的、Bot 的回复、例行任务的指令都算；
 *   server 替 Bot 说的提示也算）。从没读过的对话，有任何不是自己发的消息就算未读。
 */
export type ReadState = { readAt?: number; unread: boolean };

/**
 * 对话：某个 Bot 自己的对话，或成员建的群聊。`lastMessageAt` 是最后一条消息的时间，还没有消息时没有。
 * 未读状态（D3）是发请求的成员自己的。
 */
export type Chat =
  | ({ id: string; kind: "bot"; botId: string; lastMessageAt?: number | undefined } & ReadState)
  | ({ id: string; kind: "group"; name: string; lastMessageAt?: number | undefined } & ReadState);

/** `POST /api/chats` 的请求体：建一个群聊。 */
export type CreateChatBody = { name: string };

/**
 * `GET /api/chats/:id/impact` 的响应：删除这个群聊会一起删掉什么。`messages` 是里面的消息条数；
 * `routines` 是把结果发到这个群聊的例行任务（它们属于各自的 Bot，随群聊一起删掉）。
 */
export type ChatImpact = {
  messages: number;
  routines: { id: string; name: string; botId: string }[];
};

/** `POST /api/chats/:id/read` 的请求体（D3）：读到了这条消息（打开对话并滚动到底部时，那时最后一条消息的 id）。 */
export type MarkReadBody = { messageId: string };
