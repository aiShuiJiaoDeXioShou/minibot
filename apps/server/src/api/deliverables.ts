/**
 * 成果的接口（D2）：`GET /deliverables`（全团队）、`GET /bots/:id/deliverables`（一个 Bot 的）、`DELETE /deliverables/:id`，
 * 以及 runner 交付文件的入口 `POST /runner/deliver`（任务令牌鉴权，`@minibot/protocol` 的 `DELIVER_PATH`）。
 * 文件的下载和预览在 `files.ts`（同目录），存取在 `../files.ts`。
 */
import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./http.ts";

/** 成果的接口，挂在 `/api` 下。 */
export function deliverablesApi(_deps: ApiDeps) {
  // shortcut: D2 在这里实现上面列出的四个接口；现在一个都没有，请求落到「没有这个接口」的 404。
  return new Hono<ApiEnv>();
}
