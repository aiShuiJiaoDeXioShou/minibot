/**
 * 团队记忆的接口（D6）：`GET /memory` 读全文、大小和最后是哪个 Bot 在什么时候改的。存在 `settings` 表的那一行里。
 * 网页上只读：团队记忆由 Bot 用 `team_memory` 工具改（处理函数在 `../team-memory.ts`），没有保存的接口。
 */
import type { TeamMemory } from "@minibot/protocol/api";
import { Hono } from "hono";
import { readSettings } from "../settings.ts";
import type { ApiDeps } from "./http.ts";
import type { ApiEnv } from "#core/http/env.ts";

/** 团队记忆的接口，挂在 `/api` 下。 */
export function memoryApi({ db }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/memory", async (c) => {
    const row = await readSettings(db);
    return c.json({
      text: row.teamMemory,
      size: Buffer.byteLength(row.teamMemory),
      ...(row.teamMemoryUpdatedAt && { updatedAt: row.teamMemoryUpdatedAt.getTime() }),
      ...(row.teamMemoryUpdatedBy !== null && { updatedBy: row.teamMemoryUpdatedBy }),
    } satisfies TeamMemory);
  });

  return api;
}
