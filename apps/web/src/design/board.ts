/**
 * 设计稿里看板「概况」「记忆」用的假数据（D6），由设计稿的状态（`fixtures.ts`、`store.ts`）推出来，再补上几样设计稿的状态里没有的：
 * 一个没有机器的 Bot、两件正在做的事（成员交给的、例行任务触发的），让四种情况（空闲、执行中、没有机器、离线）都看得到；
 * 技能、连接、成果的数量（等 D2、D4、D5 的假数据接上后改成从它们数）；团队记忆最后是谁在什么时候改的。
 */
import type { Bot, BotOverview, BotWork, Overview, TeamMemory } from "@minibot/protocol/api";
import type { DesignState } from "./fixtures.ts";

const HOUR = 3_600_000;

// 没有机器的 Bot（D1）：只出现在看板上，侧栏里没有它。
const SPARE: Bot = {
  id: "bot-spare-12",
  name: "备用",
  prompt: "",
  thinking: "off",
  chatId: "c-bot-spare-12",
  memory: "",
  running: false,
};

const FAKE_COUNTS: Record<string, Omit<BotOverview["counts"], "routines">> = {
  "bot-host-35": { skills: 1, connections: 0, deliverables: 0 },
  "bot-fs-26": { skills: 2, connections: 1, deliverables: 12 },
  "bot-backup-23": { skills: 3, connections: 1, deliverables: 4 },
  "bot-db-4": { skills: 1, connections: 0, deliverables: 2 },
};

/**
 * 看板要的几样假数据。
 * @param s 设计稿现在的状态
 * @param now 现在的时刻，假的「正在做的事」从它往前推
 * @returns 概况、看板上列出的 Bot（设计稿的加上没有机器的那个，执行中的标上 `running`）、团队记忆
 */
export function designBoard(
  s: DesignState,
  now: number,
): { overview: Overview; bots: Bot[]; memory: TeamMemory } {
  const fakeWork: Record<string, BotWork[]> = {
    "bot-backup-23": [
      {
        runId: "run-fake-1",
        chatId: "c-bot-backup-23",
        messageId: "m-fake-1",
        startedAt: now - 2 * 60_000,
        by: { kind: "member", id: "wang" },
      },
    ],
    "bot-fs-26": [
      {
        runId: "run-fake-2",
        chatId: "g-patrol",
        messageId: "m-fake-2",
        startedAt: now - 60_000,
        by: { kind: "routine", id: "r-patrol", name: "每日巡检" },
      },
      {
        runId: "run-fake-3",
        chatId: "g-ops",
        messageId: "m-fake-3",
        startedAt: now - 30_000,
        by: { kind: "member", id: "li" },
      },
    ],
  };
  const bots = [...s.bots, SPARE].map((b) => (fakeWork[b.id] ? { ...b, running: true } : b));
  const lastSpoke = new Map<string, number>();
  for (const m of s.messages)
    if (m.author.kind === "bot")
      lastSpoke.set(m.author.id, Math.max(lastSpoke.get(m.author.id) ?? 0, m.createdAt));
  const overview: Overview = {
    bots: bots.map((b): BotOverview => {
      const routines = s.routines.filter((r) => r.botId === b.id);
      const next = routines
        .filter((r) => r.enabled && r.nextAt !== undefined)
        .map((r) => r.nextAt!)
        .toSorted((x, y) => x - y)[0];
      const work = fakeWork[b.id] ?? [];
      const last = Math.max(lastSpoke.get(b.id) ?? 0, ...work.map((w) => w.startedAt));
      return {
        botId: b.id,
        work,
        ...(last > 0 && { lastActiveAt: last }),
        ...(next !== undefined && { nextRoutineAt: next }),
        counts: {
          routines: routines.length,
          ...(FAKE_COUNTS[b.id] ?? { skills: 0, connections: 0, deliverables: 0 }),
        },
      };
    }),
  };
  const memory: TeamMemory = {
    text: s.memory,
    size: new TextEncoder().encode(s.memory).length,
    ...(s.memory.trim() && { updatedAt: now - 3 * HOUR, updatedBy: "bot-fs-26" }),
  };
  return { overview, bots, memory };
}
