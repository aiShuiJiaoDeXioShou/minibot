/**
 * 看板「概况」（D6）：每个 Bot 一行，正在做什么、最近什么时候活动、名下有多少东西。
 */

/**
 * 一个 Bot 正在做的一件事：一次执行中的任务。`by` 是谁交给它的：成员（在哪条对话里发的消息），或者哪条例行任务触发的。
 * `messageId` 是它的那条回复，点了可以跳过去。
 */
export type BotWork = {
  runId: string;
  chatId: string;
  messageId: string;
  startedAt: number;
  by: { kind: "member"; id: string } | { kind: "routine"; id: string; name: string };
};

/**
 * 看板「概况」里一个 Bot 的那一行（D6）。机器名和在线状态网页从 `Bot.machineId` 和机器列表取，这里不重复。
 * - `work`：正在执行的任务，空数组就是空闲。
 * - `lastActiveAt`：最近一次任务开始的时间，或它在对话里最近一次发言的时间，取较晚的；从没有过时没有。
 * - `nextRoutineAt`：它启用中的例行任务里最近的下一次定时触发；没有时没有。
 * - `counts`：例行任务、它能用的技能（团队共享的加它自己的）、它能用的连接（同上）、成果的条数。
 */
export type BotOverview = {
  botId: string;
  work: BotWork[];
  lastActiveAt?: number;
  nextRoutineAt?: number;
  counts: { routines: number; skills: number; connections: number; deliverables: number };
};

/**
 * `GET /api/overview` 的响应：每个 Bot 一行，顺序和 `GET /api/bots` 相同。
 * 网页在这些事件之后重新取：`run`、`message`、`changed` 的 `bots`、`machines`、`routines`、`skills`、`connections`、`deliverables`。
 */
export type Overview = { bots: BotOverview[] };
