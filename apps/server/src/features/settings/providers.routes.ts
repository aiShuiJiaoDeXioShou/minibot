/**
 * 模型接入的接口（PRD M-5、M-6），挂在 `/api` 下：`GET /providers` 列出 pi 支持的 provider 和各自是否已接入，
 * `POST /providers/:id/login` 开始接入，`POST /providers/:id/logout` 退出。接入的每一步经 `/ws` 发，见 `providers.service.ts`。
 */
import { type Ok, type Provider, startLoginBodySchema } from "@minibot/protocol/api";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { parseBody } from "#core/http/body.ts";
import type { ApiEnv } from "#core/http/env.ts";
import type { ProvidersService } from "./providers.service.ts";

/** 模型接入的三个接口。 */
export function createProvidersRoutes(providers: ProvidersService) {
  return (
    new Hono<ApiEnv>()
      // 全部 provider 的模型加起来有一千多个，响应约 70 KB，压缩后不到十分之一。
      .get("/providers", compress(), async (c) =>
        c.json((await providers.list()) satisfies Provider[]),
      )
      .post("/providers/:id/login", async (c) => {
        const body = await parseBody(c, startLoginBodySchema);
        providers.startLogin(c.get("sessionId"), c.req.param("id"), body);
        return c.json({ ok: true } satisfies Ok);
      })
      .post("/providers/:id/logout", async (c) => {
        await providers.logout(c.req.param("id"));
        return c.json({ ok: true } satisfies Ok);
      })
  );
}
