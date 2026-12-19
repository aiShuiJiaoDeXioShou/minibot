/**
 * 设置的接口，挂在 `/api` 下：`GET /settings` 读，`PATCH /settings` 改默认模型和默认时区，`POST /settings/join-key` 更换加入密钥。
 * 请求体用 `@minibot/protocol/api` 里的 schema 校验；业务规则在 `settings.service.ts`。
 * 响应里的 `serverUrl` 在没设 `MINIBOT_URL` 时按这次请求的请求头推断，所以把取请求头的函数交给 service。
 */
import { type Settings, updateSettingsBodySchema } from "@minibot/protocol/api";
import { Hono } from "hono";
import { parseBody } from "#core/http/body.ts";
import type { ApiContext, ApiEnv } from "#core/http/env.ts";
import type { RequestHeader, SettingsService } from "./settings.service.ts";

const headerOf =
  (c: ApiContext): RequestHeader =>
  (name) =>
    c.req.header(name);

/** 设置的三个接口。 */
export function createSettingsRoutes(settings: SettingsService) {
  return new Hono<ApiEnv>()
    .get("/settings", async (c) => c.json((await settings.read(headerOf(c))) satisfies Settings))
    .patch("/settings", async (c) => {
      const body = await parseBody(c, updateSettingsBodySchema);
      return c.json((await settings.update(body, headerOf(c))) satisfies Settings);
    })
    .post("/settings/join-key", async (c) =>
      c.json((await settings.rotateJoinKey(headerOf(c))) satisfies Settings),
    );
}
