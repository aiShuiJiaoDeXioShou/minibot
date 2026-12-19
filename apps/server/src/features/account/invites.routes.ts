/**
 * 邀请链接的接口（PRD A-1），挂在 `/api` 下：`POST /invites` 生成（要登录），`GET /invites/:token` 查是否还能用、
 * `POST /invites/:token/accept` 用它注册并登录（这两个不用登录，拿到链接的人还没有账号）。业务规则在 `account.service.ts`。
 */
import { accountBodySchema, type Invite, type InviteStatus } from "@minibot/protocol/api";
import { Hono } from "hono";
import { parseBody } from "#core/http/body.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import type { AccountService } from "./account.service.ts";
import { signIn } from "./session.routes.ts";

/** 邀请链接的三个接口。 */
export function createInvitesRoutes(account: AccountService) {
  return new Hono<ApiEnv>()
    .post("/invites", async (c) =>
      c.json((await account.createInvite(currentMember(c).id)) satisfies Invite),
    )
    .get("/invites/:token", async (c) =>
      c.json((await account.inviteStatus(c.req.param("token"))) satisfies InviteStatus),
    )
    .post("/invites/:token/accept", async (c) => {
      const body = await parseBody(c, accountBodySchema);
      const member = await account.acceptInvite(c.req.param("token"), body);
      return c.json(await signIn(c, account, member));
    });
}
