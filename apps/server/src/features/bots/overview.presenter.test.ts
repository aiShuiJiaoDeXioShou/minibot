import assert from "node:assert/strict";
import { test } from "node:test";
import { type OverviewRows, presentOverview } from "./overview.presenter.ts";

const empty: OverviewRows = {
  bots: [],
  work: [],
  runTimes: [],
  spoken: [],
  routines: [],
  skills: [],
  connections: [],
  deliverables: [],
};

test("每个 Bot 一行：最近活动取最晚的时间，数量加上团队共享的，没有的项不写", () => {
  const started = new Date("2026-12-19T08:00:00Z");
  const spoke = new Date("2026-12-19T09:00:00Z");
  const overview = presentOverview({
    ...empty,
    bots: [{ id: "b1" }, { id: "b2" }],
    runTimes: [{ botId: "b1", started, ended: null }],
    spoken: [{ botId: "b1", at: spoke }],
    // 原样写的 SQL 聚合出来的时间是字符串。
    routines: [{ botId: "b1", count: 2, next: "2026-12-20 01:00:00+00" }],
    skills: [
      { botId: null, count: 3 },
      { botId: "b1", count: 1 },
    ],
    connections: [{ botId: null, count: 1 }],
    deliverables: [{ botId: "b2", count: 5 }],
  });
  assert.deepEqual(overview.bots, [
    {
      botId: "b1",
      work: [],
      lastActiveAt: spoke.getTime(),
      nextRoutineAt: Date.parse("2026-12-20T01:00:00Z"),
      counts: { routines: 2, skills: 4, connections: 1, deliverables: 0 },
    },
    {
      botId: "b2",
      work: [],
      counts: { routines: 0, skills: 3, connections: 1, deliverables: 5 },
    },
  ]);
});

test("执行中的任务按 Bot 分组；找不到是谁交给它的就不列", () => {
  const startedAt = new Date("2026-12-19T08:00:00Z");
  const base = { botId: "b1", chatId: "c1", startedAt, routineName: null };
  const overview = presentOverview({
    ...empty,
    bots: [{ id: "b1" }],
    work: [
      { ...base, runId: "r1", messageId: "m1", memberId: "u1", routineId: null },
      { ...base, runId: "r2", messageId: "m2", memberId: null, routineId: null },
    ],
  });
  assert.deepEqual(overview.bots[0]!.work, [
    {
      runId: "r1",
      chatId: "c1",
      messageId: "m1",
      startedAt: startedAt.getTime(),
      by: { kind: "member", id: "u1" },
    },
  ]);
});
