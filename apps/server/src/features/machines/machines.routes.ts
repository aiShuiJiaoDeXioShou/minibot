/**
 * 机器的接口（PRD N-1），挂在 `/api` 下：`GET /machines` 列表、`PATCH /machines/:id` 改名、`DELETE /machines/:id` 移除。
 * 请求体用 `@minibot/protocol/api` 里的 schema 校验；业务规则在 `machines.service.ts`。
 */
import { type Machine, type Ok, renameMachineBodySchema } from "@minibot/protocol/api";
import { Hono } from "hono";
import { parseBody } from "#core/http/body.ts";
import type { ApiEnv } from "#core/http/env.ts";
import type { MachinesService } from "./machines.service.ts";

/** 机器的三个接口。 */
export function createMachinesRoutes(machines: MachinesService) {
  return new Hono<ApiEnv>()
    .get("/machines", async (c) => c.json((await machines.list()) satisfies Machine[]))
    .patch("/machines/:id", async (c) => {
      const body = await parseBody(c, renameMachineBodySchema);
      return c.json((await machines.rename(c.req.param("id"), body)) satisfies Machine);
    })
    .delete("/machines/:id", async (c) => {
      await machines.remove(c.req.param("id"));
      return c.json({ ok: true } satisfies Ok);
    });
}
