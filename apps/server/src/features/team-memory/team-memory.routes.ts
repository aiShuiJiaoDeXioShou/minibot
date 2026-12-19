/**
 * 团队记忆的接口（D6），挂在 `/api` 下：`GET /memory` 读全文、大小和最后是哪个 Bot 在什么时候改的。
 * 网页上只读：团队记忆由 Bot 用 `team_memory` 工具改（`team-memory.tool.ts`），没有保存的接口。
 */
import type { TeamMemory } from "@minibot/protocol/api";
import { Hono } from "hono";
import type { ApiEnv } from "#core/http/env.ts";
import type { TeamMemoryService } from "./team-memory.service.ts";

/** 团队记忆的接口。 */
export function createTeamMemoryRoutes(teamMemory: TeamMemoryService) {
  return new Hono<ApiEnv>().get("/memory", async (c) =>
    c.json((await teamMemory.get()) satisfies TeamMemory),
  );
}
