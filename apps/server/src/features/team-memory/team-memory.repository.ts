/**
 * 团队记忆的数据库查询：全文和最后一次改动存在 `settings` 那一行的三列里（`team_memory`、`team_memory_updated_at`、
 * `team_memory_updated_by`）。那一行由 server 第一次启动时插入（设置那边负责），这里只读、只改这三列。
 */
import { eq } from "drizzle-orm";
import type { Executor } from "#core/db/client.ts";
import { settings } from "#core/db/schema/index.ts";

/** 团队记忆在 `settings` 那一行里的三列。 */
export type TeamMemoryRow = Pick<
  typeof settings.$inferSelect,
  "teamMemory" | "teamMemoryUpdatedAt" | "teamMemoryUpdatedBy"
>;

/**
 * 读团队记忆的三列。
 * @returns 还没有 `settings` 那一行时是 `undefined`
 */
export async function readTeamMemory(db: Executor): Promise<TeamMemoryRow | undefined> {
  const [row] = await db
    .select({
      teamMemory: settings.teamMemory,
      teamMemoryUpdatedAt: settings.teamMemoryUpdatedAt,
      teamMemoryUpdatedBy: settings.teamMemoryUpdatedBy,
    })
    .from(settings);
  return row;
}

/**
 * 锁住 `settings` 那一行（`select … for update`，锁到事务结束），读出团队记忆的全文。要在事务里调用：
 * 两个 Bot 同时改时，后一个在这里等前一个提交，读到的是前一个改完的全文。
 * @returns 还没有那一行时是空字符串
 */
export async function lockTeamMemory(tx: Executor): Promise<string> {
  const [row] = await tx.select({ teamMemory: settings.teamMemory }).from(settings).for("update");
  return row?.teamMemory ?? "";
}

/**
 * 写团队记忆的全文，记下改它的 Bot 和时间。
 * @param change `botId` 是改它的 Bot，`at` 是改动的时间
 */
export async function writeTeamMemory(
  db: Executor,
  change: { text: string; botId: string; at: Date },
): Promise<void> {
  await db
    .update(settings)
    .set({
      teamMemory: change.text,
      teamMemoryUpdatedAt: change.at,
      teamMemoryUpdatedBy: change.botId,
    })
    .where(eq(settings.id, 1));
}
