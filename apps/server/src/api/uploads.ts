/**
 * 附件的上传（D7）：成员发消息前先 `POST /uploads` 拿到文件 id（格式见 `@minibot/protocol/api` 的 `RawApi`）；
 * runner 下载附件的入口 `GET /runner/attachments/:id`（任务令牌鉴权，`@minibot/protocol` 的 `ATTACHMENT_PATH`）。
 * 发消息时怎么带附件在 `messages.ts` 和 `../runs.ts`，任务下发时的附件清单在 `../attachments.ts`。
 */
import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./http.ts";

/** 附件上传和 runner 下载附件的接口，挂在 `/api` 下。 */
export function uploadsApi(_deps: ApiDeps) {
  // shortcut: D7 在这里实现这两个接口。
  return new Hono<ApiEnv>();
}
