/**
 * 看板「概况」的接口（D6）：`GET /overview`，每个 Bot 一行：在做什么、最近活动、下次例行任务、几样东西的数量。
 * 团队记忆的只读接口在 `memory.ts`。
 */
import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./http.ts";

/** 看板概况的接口，挂在 `/api` 下。 */
export function overviewApi(_deps: ApiDeps) {
  // shortcut: D6 在这里实现 `GET /overview`。
  return new Hono<ApiEnv>();
}
