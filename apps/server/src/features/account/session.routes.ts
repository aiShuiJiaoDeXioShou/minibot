/**
 * 登录状态的接口（PRD A-1、D-4 的第一步），挂在 `/api` 下：`GET /session`、`POST /setup`、`POST /login`、`POST /logout`，都不用登录。
 * 登录成功后开登录会话、写 cookie 的那一步（`signIn`）也给邀请注册和重置密码的接口用。业务规则在 `account.service.ts`。
 */
import {
  accountBodySchema,
  loginBodySchema,
  type Member,
  type Ok,
  type SessionState,
  type SignedIn,
} from "@minibot/protocol/api";
import { Hono } from "hono";
import { parseBody } from "#core/http/body.ts";
import { clearSessionCookie, setSessionCookie } from "#core/http/cookie.ts";
import type { ApiContext, ApiEnv } from "#core/http/env.ts";
import type { AccountService } from "./account.service.ts";

/** 给成员开一个登录会话并写进 cookie，返回登录成功的响应体。 */
export async function signIn(
  c: ApiContext,
  account: AccountService,
  member: Member,
): Promise<SignedIn> {
  setSessionCookie(c, await account.openSession(member.id));
  return { state: "signedIn", member };
}

/** 登录状态的四个接口。 */
export function createSessionRoutes(account: AccountService) {
  return new Hono<ApiEnv>()
    .get("/session", async (c) =>
      c.json((await account.state(c.get("member"))) satisfies SessionState),
    )
    .post("/setup", async (c) => {
      const body = await parseBody(c, accountBodySchema);
      return c.json(await signIn(c, account, await account.setup(body)));
    })
    .post("/login", async (c) => {
      const body = await parseBody(c, loginBodySchema);
      return c.json(await signIn(c, account, await account.login(body)));
    })
    .post("/logout", async (c) => {
      await account.logout(c.req.header("cookie"), c.get("sessionId"));
      clearSessionCookie(c);
      return c.json({ ok: true } satisfies Ok);
    });
}
