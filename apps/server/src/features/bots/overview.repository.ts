/**
 * 看板「概况」（D6）的查询。条数是固定的，不随 Bot 的数量增加：各项按 `bot_id` 分组一次查出来，
 * 由 `overview.presenter.ts` 在内存里按 Bot 拼起来。
 */
import { asc, count, eq, inArray, max, min, sql } from "drizzle-orm";
import type { Executor } from "#core/db/client.ts";
import {
  bots,
  connections,
  deliverables,
  messages,
  routines,
  runs,
  skills,
} from "#core/db/schema/index.ts";

/** 全部 Bot 的 id，顺序和 `GET /bots` 相同（创建时间、id）。 */
export async function listBotIds(db: Executor) {
  return db.select({ id: bots.id }).from(bots).orderBy(asc(bots.createdAt), asc(bots.id));
}

/**
 * 执行中的任务各自的对话、回复，和是谁交给它的，按任务开始的先后。
 * 例行任务触发的：同一个触发标记的那条指令消息里有例行任务的 id 和名称。成员触发的：触发消息在回复之前插入（`features/chats/dispatch.service.ts`），
 * 取这个对话里回复之前最近的一条成员消息。两样都找不到时（触发消息被删了）两列都是空的。
 * @param runIds hub 里执行中的任务，不能是空的
 */
export async function runningWork(db: Executor, runIds: string[]) {
  return db
    .select({
      runId: runs.id,
      botId: runs.botId,
      chatId: runs.channelId,
      startedAt: runs.startedAt,
      messageId: messages.id,
      memberId: sql<string | null>`(
        select t.author_id from ${messages} t
        where t.channel_id = ${runs.channelId} and t.author_kind = 'member' and t.created_at <= ${messages.createdAt}
        order by t.created_at desc, t.id desc limit 1)`,
      routineId: sql<string | null>`(
        select t.routine_id from ${messages} t
        where t.fire_id = ${runs.fireId} and t.author_kind = 'routine' limit 1)`,
      routineName: sql<string | null>`(
        select t.routine_name from ${messages} t
        where t.fire_id = ${runs.fireId} and t.author_kind = 'routine' limit 1)`,
    })
    .from(runs)
    .innerJoin(messages, eq(messages.runId, runs.id))
    .where(inArray(runs.id, runIds))
    .orderBy(asc(runs.startedAt), asc(runs.id));
}

/** 每个 Bot 最近一次任务开始和结束的时间。 */
export async function runTimes(db: Executor) {
  return db
    .select({ botId: runs.botId, started: max(runs.startedAt), ended: max(runs.endedAt) })
    .from(runs)
    .groupBy(runs.botId);
}

/** 每个 Bot 最近一次在对话里发言的时间：它的回复和替它发的提示。 */
export async function lastSpoken(db: Executor) {
  return db
    .select({ botId: messages.authorId, at: max(messages.createdAt) })
    .from(messages)
    .where(eq(messages.authorKind, "bot"))
    .groupBy(messages.authorId);
}

/** 每个 Bot 有几条例行任务，和启用着的那些里最早的下次触发时间（原样写的 SQL，读出来是字符串）。 */
export async function routineStats(db: Executor) {
  return db
    .select({
      botId: routines.botId,
      count: count(),
      next: min(sql<string | null>`case when ${routines.enabled} then ${routines.nextAt} end`),
    })
    .from(routines)
    .groupBy(routines.botId);
}

/** 按归属数技能：`botId` 为空的那一组是团队共享的。 */
export async function skillCounts(db: Executor) {
  return db
    .select({ botId: skills.ownerBotId, count: count() })
    .from(skills)
    .groupBy(skills.ownerBotId);
}

/** 按归属数连接（MCP）：`botId` 为空的那一组是团队共享的。 */
export async function connectionCounts(db: Executor) {
  return db
    .select({ botId: connections.ownerBotId, count: count() })
    .from(connections)
    .groupBy(connections.ownerBotId);
}

/** 每个 Bot 交付过几份成果。 */
export async function deliverableCounts(db: Executor) {
  return db
    .select({ botId: deliverables.botId, count: count() })
    .from(deliverables)
    .groupBy(deliverables.botId);
}
