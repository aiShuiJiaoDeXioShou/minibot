/**
 * 把看板「概况」的几组查询结果（`overview.repository.ts`）按 Bot 拼成接口里的 `Overview`（D6），每个 Bot 一行。
 * - 「正在做什么」以 hub 里执行中的任务为准（和 `GET /bots` 的 `running` 一致），查询只补上对话、回复和是谁交给它的。
 * - 「最近活动」取任务开始、任务结束和它在对话里发言（回复和替它发的提示）这几个时间里最晚的。
 * - 技能、连接的数量是它能用的：团队共享的加它自己的。
 */
import type { BotOverview, BotWork, Overview } from "@minibot/protocol/api";
import type {
  connectionCounts,
  deliverableCounts,
  lastSpoken,
  listBotIds,
  routineStats,
  runningWork,
  runTimes,
  skillCounts,
} from "./overview.repository.ts";

type Rows<F extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<F>>;

/** 拼概况要的查询结果，各项来自 `overview.repository.ts` 里同名的函数。`work` 在没有执行中的任务时是空的。 */
export type OverviewRows = {
  bots: Rows<typeof listBotIds>;
  work: Rows<typeof runningWork>;
  runTimes: Rows<typeof runTimes>;
  spoken: Rows<typeof lastSpoken>;
  routines: Rows<typeof routineStats>;
  skills: Rows<typeof skillCounts>;
  connections: Rows<typeof connectionCounts>;
  deliverables: Rows<typeof deliverableCounts>;
};

// 执行中的任务按 Bot 分组。找不到交给它的人（触发消息被删了）时这一项不列，Bot 仍然按执行中显示（`GET /bots` 的 `running`）。
function worksByBot(rows: OverviewRows["work"]): Map<string, BotWork[]> {
  const byBot = new Map<string, BotWork[]>();
  for (const row of rows) {
    const by: BotWork["by"] | undefined =
      row.routineId !== null
        ? { kind: "routine", id: row.routineId, name: row.routineName ?? "" }
        : row.memberId !== null
          ? { kind: "member", id: row.memberId }
          : undefined;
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

// 几个时间里最晚的，毫秒；聚合出来的时间有的是 `Date`，原样写的 SQL 读出来是字符串。
const later = (...times: (Date | string | null | undefined)[]) =>
  times.reduce<number | undefined>((acc, t) => {
    if (!t) return acc;
    const ms = new Date(t).getTime();
    return acc === undefined || ms > acc ? ms : acc;
  }, undefined);

const byBotId = <T extends { botId: string | null }>(rows: T[]) =>
  new Map(rows.map((row) => [row.botId, row]));

/** 拼看板「概况」：每个 Bot 一行，顺序和 `rows.bots` 相同。 */
export function presentOverview(rows: OverviewRows): Overview {
  const work = worksByBot(rows.work);
  const runMap = byBotId(rows.runTimes);
  const spokeMap = byBotId(rows.spoken);
  const routineMap = byBotId(rows.routines);
  const skillMap = byBotId(rows.skills);
  const connectionMap = byBotId(rows.connections);
  const fileMap = byBotId(rows.deliverables);
  // 分组时 `owner_bot_id` 为空的那一组就是团队共享的。
  const teamSkills = skillMap.get(null)?.count ?? 0;
  const teamConnections = connectionMap.get(null)?.count ?? 0;

  return {
    bots: rows.bots.map(({ id }): BotOverview => {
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
