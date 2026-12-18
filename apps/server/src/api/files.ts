/**
 * 文件的下载和预览（D2 实现，D7 的附件共用）：`GET /files/:id`，`inline=1` 时是预览，格式见 `@minibot/protocol/api` 的 `RawApi`。
 * 内容从 `../files.ts` 的文件存储里流式读出。
 */
import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./http.ts";

/** 文件下载的接口，挂在 `/api` 下。 */
export function filesApi(_deps: ApiDeps) {
  // shortcut: D2 在这里实现 `GET /files/:id`。
  return new Hono<ApiEnv>();
}
