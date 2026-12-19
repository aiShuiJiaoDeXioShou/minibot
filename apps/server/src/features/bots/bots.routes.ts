/**
 * Bot 的接口（PRD N-3、N-4），挂在 `/api` 下：`GET /bots` 列表、`POST /bots` 新建、`PATCH /bots/:id` 编辑、`DELETE /bots/:id` 删除。
 * 请求体用 `@minibot/protocol/api` 里的 schema 校验，规则和报错原文写在那里；业务规则在 `bots.service.ts`。
 */
import { type Bot, createBotBodySchema, type Ok, updateBotBodySchema } from "@minibot/protocol/api";
import { Hono } from "hono";
import { parseBody } from "#core/http/body.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import type { BotsService } from "./bots.service.ts";

/** Bot 的四个接口。 */
export function createBotsRoutes(bots: BotsService) {
  return new Hono<ApiEnv>()
    .get("/bots", async (c) => c.json((await bots.list()) satisfies Bot[]))
    .post("/bots", async (c) => {
      const body = await parseBody(c, createBotBodySchema);
      return c.json((await bots.create(body)) satisfies Bot);
    })
    .patch("/bots/:id", async (c) => {
      const memberId = currentMember(c).id;
      const body = await parseBody(c, updateBotBodySchema);
      return c.json((await bots.update(c.req.param("id"), body, memberId)) satisfies Bot);
    })
    .delete("/bots/:id", async (c) => {
      await bots.remove(c.req.param("id"));
      return c.json({ ok: true } satisfies Ok);
    });
}
