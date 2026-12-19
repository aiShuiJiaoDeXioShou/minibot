/**
 * `messages` 表的写入。现在只有插一行：server 替 Bot 发的消息经这里写库。
 * 对话的其余查询（发消息、取消息、任务的回复）还在 `runs.ts` 等旧模块里，迁进 `features/chats/` 时加在这里。
 */
import type { Executor } from "#core/db/client.ts";
import { messages } from "#core/db/schema/index.ts";

/** `messages` 表的一行。 */
export type MessageRow = typeof messages.$inferSelect;

/** 插一条消息时写的列；不写的列用表的默认值（id、时间，`parts` 为空）。 */
export type NewMessage = typeof messages.$inferInsert;

/**
 * 往 `messages` 表插一行。
 * @param db 数据库，或者调用方开的事务：在事务里时，这一行和调用方的别的改动一起提交或回滚
 * @returns 插好的整行，带着数据库填的 id 和 `created_at`
 */
export async function insertMessage(db: Executor, values: NewMessage): Promise<MessageRow> {
  const [row] = await db.insert(messages).values(values).returning();
  // `insert … returning` 插一行就返回一行。
  return row!;
}
