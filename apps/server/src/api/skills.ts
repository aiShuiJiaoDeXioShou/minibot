/**
 * 技能的接口（D4）。网页只读：`GET /skills`、`GET /skills/:id`、`GET /skills/:id/file`。
 * runner 的两个入口（任务令牌鉴权）：上传技能文件夹 `POST /runner/skill-uploads`（`SKILL_UPLOAD_PATH`），
 * 取用一条技能 `GET /runner/skills/:name`（`SKILL_PATH`）。`skill` 工具的管理动作走 `call`，处理函数在 `../skills.ts`。
 *
 * 上传的请求体是 JSON，内容 base64 编码，所以请求体的上限比 `SKILL_MAX_BYTES` 大三分之一多一点；解码后的大小在 `parseBundle` 里按约定的上限查。
 */
import { SKILL_MAX_BYTES, SKILL_PATH, SKILL_UPLOAD_PATH } from "@minibot/protocol";
import type { ApiError, Skill, SkillDetail, SkillFileContent } from "@minibot/protocol/api";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  listSkills,
  parseBundle,
  saveUpload,
  skillBundle,
  skillDetail,
  skillFileContent,
} from "../skills.ts";
import type { ApiDeps } from "./http.ts";
import type { ApiEnv } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { runnerJob } from "#core/http/runner-job.ts";

// base64 让内容变成 4/3 倍，再给文件名和 JSON 的符号留出余量。
const UPLOAD_BODY_MAX = Math.ceil((SKILL_MAX_BYTES * 4) / 3) + 1024 * 1024;

// `SKILL_PATH` 这些常量带着 `/api` 前缀，这里的路由挂在 `/api` 下。
const under = (path: string) => path.replace(/^\/api/, "");

/** 技能的接口，挂在 `/api` 下。 */
export function skillsApi({ db, hub }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/skills", async (c) => c.json((await listSkills(db)) satisfies Skill[]));

  api.get("/skills/:id", async (c) => {
    const detail = await skillDetail(db, c.req.param("id"));
    if (!detail) throw new HttpError(404, "没有这条技能");
    return c.json(detail satisfies SkillDetail);
  });

  api.get("/skills/:id/file", async (c) => {
    const path = c.req.query("path");
    if (!path) throw new HttpError(400, "要写明 path");
    const content = await skillFileContent(db, c.req.param("id"), path);
    if (!content) throw new HttpError(404, "没有这条技能或这个文件");
    return c.json(content satisfies SkillFileContent);
  });

  api.post(
    under(SKILL_UPLOAD_PATH),
    bodyLimit({
      maxSize: UPLOAD_BODY_MAX,
      onError: (c) =>
        c.json(
          {
            error: `技能的全部文件合计不能超过 ${SKILL_MAX_BYTES / 1024 / 1024} MB`,
          } satisfies ApiError,
          413,
        ),
    }),
    async (c) => {
      const job = runnerJob(c, hub);
      const body: unknown = await c.req.json().catch(() => undefined);
      const upload = parseBundle(body);
      if ("error" in upload) throw new HttpError(upload.status, upload.error);
      return c.json({ uploadId: saveUpload(job.id, upload) });
    },
  );

  api.get(`${under(SKILL_PATH)}/:name`, async (c) => {
    const job = runnerJob(c, hub);
    const owner = c.req.query("owner");
    if (owner !== undefined && owner !== "team" && owner !== "bot")
      throw new HttpError(400, "owner 只能是 team 或 bot");
    const bundle = await skillBundle(db, job.botId, c.req.param("name"), owner);
    if (!bundle) throw new HttpError(404, `没有你能用的技能 ${c.req.param("name")}`);
    return c.json(bundle);
  });

  return api;
}
