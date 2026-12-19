/**
 * 成果（D2）的数据库查询：`deliverables` 表，以及交付和删除成果时读写的那条回复（`messages` 表）和 Bot 在不在。
 * 只给本功能的 `deliverables.service.ts` 用。
 */
import type { Part } from "@minibot/protocol/api";
import { and, desc, eq, lt, or } from "drizzle-orm";
import type { Executor } from "#core/db/client.ts";
import { bots, deliverables, files, messages } from "#core/db/schema/index.ts";
import type { FileRow } from "./files.repository.ts";

/** `deliverables` 表的一行。 */
export type DeliverableRow = typeof deliverables.$inferSelect;

/** 登记一份成果时写的列；`created_at` 用表的默认值。 */
export type NewDeliverable = Omit<typeof deliverables.$inferInsert, "createdAt">;

/** 一份成果和它的文件。 */
export type DeliverableWithFile = { deliverable: DeliverableRow; file: FileRow };

/** 一份成果；没有时是 `undefined`。 */
export async function findDeliverable(
  db: Executor,
  id: string,
): Promise<DeliverableRow | undefined> {
  const [row] = await db.select().from(deliverables).where(eq(deliverables.id, id));
  return row;
}

/** 一份成果的创建时间（分页的游标用）；没有这份成果时是 `undefined`。 */
export async function findDeliverableCursor(
  db: Executor,
  id: string,
): Promise<{ id: string; createdAt: Date } | undefined> {
  const [row] = await db
    .select({ id: deliverables.id, createdAt: deliverables.createdAt })
    .from(deliverables)
    .where(eq(deliverables.id, id));
  return row;
}

/**
 * 取成果和它们的文件，最新的在前（同一时刻的按 id 倒序，和分页的游标一致）。
 * @param filter `botId` 只取这个 Bot 的；`before` 只取排在这份之后（更早）的；`limit` 最多几份，不写就是全部
 */
export async function listDeliverables(
  db: Executor,
  filter: {
    botId?: string | undefined;
    before?: { id: string; createdAt: Date } | undefined;
    limit?: number | undefined;
  },
): Promise<DeliverableWithFile[]> {
  const { botId, before, limit } = filter;
  const select = db
    .select({ deliverable: deliverables, file: files })
    .from(deliverables)
    .innerJoin(files, eq(files.id, deliverables.fileId))
    .where(
      and(
        botId === undefined ? undefined : eq(deliverables.botId, botId),
        before &&
          or(
            lt(deliverables.createdAt, before.createdAt),
            and(eq(deliverables.createdAt, before.createdAt), lt(deliverables.id, before.id)),
          ),
      ),
    )
    .orderBy(desc(deliverables.createdAt), desc(deliverables.id));
  return limit === undefined ? select : select.limit(limit);
}

/** 登记一份成果。 */
export async function insertDeliverable(db: Executor, values: NewDeliverable): Promise<void> {
  await db.insert(deliverables).values(values);
}

/** 有没有这个 Bot。 */
export async function botExists(db: Executor, id: string): Promise<boolean> {
  const [row] = await db.select({ id: bots.id }).from(bots).where(eq(bots.id, id));
  return row !== undefined;
}

/** 一次任务的那条回复在哪个对话里；回复不在了（所在的对话被删）时是 `undefined`。 */
export async function findReplyOfRun(
  db: Executor,
  runId: string,
): Promise<{ id: string; chatId: string } | undefined> {
  const [row] = await db
    .select({ id: messages.id, chatId: messages.channelId })
    .from(messages)
    .where(eq(messages.runId, runId));
  return row;
}

/** 一条消息在哪个对话里、存着的段落；没有这条消息时是 `undefined`。 */
export async function findMessageParts(
  db: Executor,
  id: string,
): Promise<{ id: string; chatId: string; parts: Part[] } | undefined> {
  const [row] = await db
    .select({ id: messages.id, chatId: messages.channelId, parts: messages.parts })
    .from(messages)
    .where(eq(messages.id, id));
  return row;
}

/** 换掉一条消息存着的段落。 */
export async function updateMessageParts(db: Executor, id: string, parts: Part[]): Promise<void> {
  await db.update(messages).set({ parts }).where(eq(messages.id, id));
}
