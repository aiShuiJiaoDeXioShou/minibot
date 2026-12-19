/**
 * 密码的接口，挂在 `/api` 下：改自己的密码（`POST /password`），找回密码用的重置链接——给别的成员生成（`POST /members/:id/reset`）、
 * 查是否还能用（`GET /resets/:token`）、用它设新密码并登录（`POST /resets/:token/accept`）。后两个不用登录：拿到链接的人登不上。
 * 业务规则在 `account.service.ts`。
 */
import {
  changePasswordBodySchema,
  type Ok,
  type PasswordReset,
  resetPasswordBodySchema,
  type ResetStatus,
} from "@minibot/protocol/api";
import { Hono } from "hono";
import { parseBody } from "#core/http/body.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import type { AccountService } from "./account.service.ts";
import { signIn } from "./session.routes.ts";

/** 密码的四个接口。 */
export function createPasswordRoutes(account: AccountService) {
  return new Hono<ApiEnv>()
    .post("/password", async (c) => {
      const memberId = currentMember(c).id;
      const body = await parseBody(c, changePasswordBodySchema);
      await account.changePassword(memberId, body, c.get("sessionId"));
      return c.json({ ok: true } satisfies Ok);
    })
    .post("/members/:id/reset", async (c) => {
      const memberId = currentMember(c).id;
      return c.json(
        (await account.createReset(c.req.param("id"), memberId)) satisfies PasswordReset,
      );
    })
    .get("/resets/:token", async (c) =>
      c.json((await account.resetStatus(c.req.param("token"))) satisfies ResetStatus),
    )
    .post("/resets/:token/accept", async (c) => {
      const body = await parseBody(c, resetPasswordBodySchema);
      const member = await account.acceptReset(c.req.param("token"), body);
      return c.json(await signIn(c, account, member));
    });
}
