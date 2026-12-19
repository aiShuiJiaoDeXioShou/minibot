/**
 * 看板「概况」的接口（D6）：`GET /overview`，每个 Bot 一行：在做什么、最近活动、下次例行任务、几样东西的数量。
 * 团队记忆的只读接口在 `memory.ts`。
 *
 * 查询的条数是固定的，不随 Bot 的数量增加：各项按 `bot_id` 分组一次查出来，再在内存里按 Bot 拼起来。
 * - 「正在做什么」以 hub 里执行中的任务为准（和 `GET /bots` 的 `running` 一致），数据库里只补上对话、回复和是谁交给它的。
 *   例行任务触发的：同一个触发标记的那条指令消息里有例行任务的 id 和名称。成员触发的：触发消息在回复之前插入（`runs.ts`），
 *   取这个对话里回复之前最近的一条成员消息。
 * - 「最近活动」取任务开始、任务结束和它在对话里发言（回复和替它发的提示）这几个时间里最晚的。
 * - 技能、连接的数量是它能用的：团队共享的加它自己的。
 */
import type { BotOverview, BotWork, Overview } from "@minibot/protocol/api";
import { asc, count, eq, inArray, max, min, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "#core/db/client.ts";
import type { RunningJob } from "#core/hub/hub.ts";
import {
  bots,
  connections,
  deliverables,
  messages,
  routines,
  runs,
  skills,
} from "#core/db/schema/index.ts";
import type { ApiDeps } from "./http.ts";
import type { ApiEnv } from "#core/http/env.ts";

// 执行中的任务各自的对话、回复和交给它的人或例行任务。
async function works(db: Db, running: RunningJob[]): Promise<Map<string, BotWork[]>> {
  const byBot = new Map<string, BotWork[]>();
  if (running.length === 0) return byBot;
  const rows = await db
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
    .where(
      inArray(
        runs.id,
        running.map((job) => job.id),
      ),
    )
    .orderBy(asc(runs.startedAt), asc(runs.id));
  for (const row of rows) {
    const by: BotWork["by"] | undefined =
      row.routineId !== null
        ? { kind: "routine", id: row.routineId, name: row.routineName ?? "" }
        : row.memberId !== null
          ? { kind: "member", id: row.memberId }
          : undefined;
    // 找不到交给它的人（触发消息被删了）时这一项不列，Bot 仍然按执行中显示（`GET /bots` 的 `running`）。
    if (!by) continue;
    const list = byBot.get(row.botId) ?? [];
    byBot.set(row.botId, list);
    list.push({
      runId: row.runId,
      chatId: row.chatId,
      messageId: row.messageId,
      startedAt: row.startedAt.getTime(),
      by,
    });
  }
  return byBot;
}

// 几个时间里最晚的；聚合出来的时间有的是 `Date`，原样写的 SQL 读出来是字符串。
const later = (...times: (Date | string | null | undefined)[]) =>
  times.reduce<number | undefined>((acc, t) => {
    if (!t) return acc;
    const ms = new Date(t).getTime();
    return acc === undefined || ms > acc ? ms : acc;
  }, undefined);

const byBotId = <T extends { botId: string | null }>(rows: T[]) =>
  new Map(rows.map((row) => [row.botId, row]));

/**
 * 拼看板「概况」：每个 Bot 一行，顺序和 `GET /bots` 相同（创建时间、id）。
 * @param running hub 里执行中的任务
 */
async function overview(db: Db, running: RunningJob[]): Promise<Overview> {
  const [botRows, work, runTimes, spoke, routineRows, skillRows, connectionRows, fileRows] =
    await Promise.all([
      db.select({ id: bots.id }).from(bots).orderBy(asc(bots.createdAt), asc(bots.id)),
      works(db, running),
      db
        .select({ botId: runs.botId, started: max(runs.startedAt), ended: max(runs.endedAt) })
        .from(runs)
        .groupBy(runs.botId),
      db
        .select({ botId: messages.authorId, at: max(messages.createdAt) })
        .from(messages)
        .where(eq(messages.authorKind, "bot"))
        .groupBy(messages.authorId),
      db
        .select({
          botId: routines.botId,
          count: count(),
          next: min(sql<string | null>`case when ${routines.enabled} then ${routines.nextAt} end`),
        })
        .from(routines)
        .groupBy(routines.botId),
      db
        .select({ botId: skills.ownerBotId, count: count() })
        .from(skills)
        .groupBy(skills.ownerBotId),
      db
        .select({ botId: connections.ownerBotId, count: count() })
        .from(connections)
        .groupBy(connections.ownerBotId),
      db
        .select({ botId: deliverables.botId, count: count() })
        .from(deliverables)
        .groupBy(deliverables.botId),
    ]);
  const runMap = byBotId(runTimes);
  const spokeMap = byBotId(spoke);
  const routineMap = byBotId(routineRows);
  const skillMap = byBotId(skillRows);
  const connectionMap = byBotId(connectionRows);
  const fileMap = byBotId(fileRows);
  // 分组时 `owner_bot_id` 为空的那一组就是团队共享的。
  const teamSkills = skillMap.get(null)?.count ?? 0;
  const teamConnections = connectionMap.get(null)?.count ?? 0;

  return {
    bots: botRows.map(({ id }): BotOverview => {
      const times = runMap.get(id);
      const lastActiveAt = later(times?.started, times?.ended, spokeMap.get(id)?.at);
      const routine = routineMap.get(id);
      const next = later(routine?.next);
      return {
        botId: id,
        work: work.get(id) ?? [],
        ...(lastActiveAt !== undefined && { lastActiveAt }),
        ...(next !== undefined && { nextRoutineAt: next }),
        counts: {
          routines: routine?.count ?? 0,
          skills: teamSkills + (skillMap.get(id)?.count ?? 0),
          connections: teamConnections + (connectionMap.get(id)?.count ?? 0),
          deliverables: fileMap.get(id)?.count ?? 0,
        },
      };
    }),
  };
}

/** 看板概况的接口，挂在 `/api` 下。 */
export function overviewApi({ db, hub }: ApiDeps) {
  const api = new Hono<ApiEnv>();
  api.get("/overview", async (c) => c.json((await overview(db, hub.running())) satisfies Overview));
  return api;
}
