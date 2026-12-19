/**
 * 看板「概况」（D6）：每个 Bot 在做什么、最近活动、下次例行任务、几样东西的数量。
 * 执行中的任务以 hub 为准，其余从数据库查（`overview.repository.ts`），拼起来在 `overview.presenter.ts`。
 * 团队记忆的只读接口不在这里（`features/team-memory/team-memory.routes.ts`）。
 */
import type { Overview } from "@minibot/protocol/api";
import type { Db } from "#core/db/client.ts";
import type { Hub } from "#core/hub/hub.ts";
import { presentOverview } from "./overview.presenter.ts";
import {
  connectionCounts,
  deliverableCounts,
  lastSpoken,
  listBotIds,
  routineStats,
  runningWork,
  runTimes,
  skillCounts,
} from "./overview.repository.ts";

/** 看板概况这一层，见 `createOverviewService`。 */
export type OverviewService = ReturnType<typeof createOverviewService>;

/** 创建看板概况这一层。一个 server 进程只建一个（`app.ts`）。 */
export function createOverviewService({ db, hub }: { db: Db; hub: Hub }) {
  return {
    /** 看板「概况」，每个 Bot 一行，顺序和 `GET /bots` 相同。几项查询并行执行。 */
    async get(): Promise<Overview> {
      const running = hub.running();
      const [bots, work, times, spoken, routines, skills, connections, deliverables] =
        await Promise.all([
          listBotIds(db),
          running.length === 0
            ? []
            : runningWork(
                db,
                running.map((job) => job.id),
              ),
          runTimes(db),
          lastSpoken(db),
          routineStats(db),
          skillCounts(db),
          connectionCounts(db),
          deliverableCounts(db),
        ]);
      return presentOverview({
        bots,
        work,
        runTimes: times,
        spoken,
        routines,
        skills,
        connections,
        deliverables,
      });
    },
  };
}
