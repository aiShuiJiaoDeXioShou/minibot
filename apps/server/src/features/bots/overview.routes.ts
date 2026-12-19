/**
 * 看板「概况」的接口（D6），挂在 `/api` 下：`GET /overview`。内容见 `overview.service.ts`。
 */
import type { Overview } from "@minibot/protocol/api";
import { Hono } from "hono";
import type { ApiEnv } from "#core/http/env.ts";
import type { OverviewService } from "./overview.service.ts";

/** 看板概况的接口。 */
export function createOverviewRoutes(overview: OverviewService) {
  return new Hono<ApiEnv>().get("/overview", async (c) =>
    c.json((await overview.get()) satisfies Overview),
  );
}
