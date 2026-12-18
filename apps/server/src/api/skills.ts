/**
 * 技能的接口（D4）。网页只读：`GET /skills`、`GET /skills/:id`、`GET /skills/:id/file`。
 * runner 的两个入口（任务令牌鉴权）：上传技能文件夹 `POST /runner/skill-uploads`（`SKILL_UPLOAD_PATH`），
 * 取用一条技能 `GET /runner/skills/:name`（`SKILL_PATH`）。`skill` 工具的管理动作走 `call`，处理函数在 `../skills.ts`。
 */
import { Hono } from "hono";
import type { ApiDeps, ApiEnv } from "./http.ts";

/** 技能的接口，挂在 `/api` 下。 */
export function skillsApi(_deps: ApiDeps) {
  // shortcut: D4 在这里实现上面列出的五个接口。
  return new Hono<ApiEnv>();
}
