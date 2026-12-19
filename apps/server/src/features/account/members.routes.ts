/**
 * 成员的接口（PRD A-2），挂在 `/api` 下：`GET /members` 列出，`DELETE /members/:id` 移除（不能移除自己）。
 * 业务规则在 `account.service.ts`。
 */
import type { Member, Ok } from "@minibot/protocol/api";
import { Hono } from "hono";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import type { AccountService } from "./account.service.ts";

/** 成员的两个接口。 */
export function createMembersRoutes(account: AccountService) {
  return new Hono<ApiEnv>()
    .get("/members", async (c) => c.json((await account.listMembers()) satisfies Member[]))
    .delete("/members/:id", async (c) => {
      await account.removeMember(c.req.param("id"), currentMember(c).id);
      return c.json({ ok: true } satisfies Ok);
    });
}
