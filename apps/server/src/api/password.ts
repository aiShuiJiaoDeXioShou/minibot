/**
 * 密码的接口：改自己的密码（`POST /password`），找回密码用的重置链接——给别的成员生成（`POST /members/:id/reset`）、
 * 查是否还能用（`GET /resets/:token`）、用它设新密码并登录（`POST /resets/:token/accept`）。后两个不用登录：拿到链接的人登不上。
 * 产品不发邮件，重置链接由生成它的成员自己转交；谁都登不上时在 server 上执行 `minibot reset-password`（`cli/reset-password.ts`）。
 *
 * 改密码和重置后，这个成员别的登录会话一律失效，已经连着的 `/ws` 也断开（`events.closeSession`），
 * 网页收到断开后重新取登录状态，回到登录页。
 */
import type {
  ChangePasswordBody,
  Ok,
  PasswordReset,
  ResetPasswordBody,
} from "@minibot/protocol/api";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { endSessions, hashPassword, verifyPassword } from "../auth.ts";
import { createReset, redeemReset, resetStatus, revokeResets } from "../resets.ts";
import { users } from "#core/db/schema/index.ts";
import { type ApiDeps, text } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";
import { signIn } from "./session.ts";

// 新密码的规则和注册时一样（`session.ts` 的 `parseAccount`）。
const newPassword = (body: Record<string, unknown>, key: string) =>
  text(body, key, "新密码", { min: 8, max: 200, trim: false });

/** 密码的四个接口，挂在 `/api` 下。 */
export function passwordApi({ db, events }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.post("/password", async (c) => {
    const me = currentMember(c);
    const raw = await jsonBody(c);
    const body: ChangePasswordBody = {
      current: text(raw, "current", "现在的密码", { max: 200, trim: false }),
      password: newPassword(raw, "password"),
    };
    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, me.id));
    if (!row || !(await verifyPassword(body.current, row.passwordHash)))
      throw new HttpError(400, "现在的密码不对，请重新输入");
    const passwordHash = await hashPassword(body.password);
    const ended = await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, me.id));
      // 别人为他生成的重置链接也作废：他已经记得密码了，留着的链接只会让拿到它的人能改他的密码。
      await revokeResets(tx, me.id);
      return endSessions(tx, me.id, c.get("sessionId"));
    });
    for (const id of ended) events.closeSession(id);
    return c.json({ ok: true } satisfies Ok);
  });

  api.post("/members/:id/reset", async (c) => {
    const me = currentMember(c);
    const id = c.req.param("id");
    if (id === me.id)
      throw new HttpError(409, "不能给自己生成重置链接，改自己的密码请用「修改密码」");
    const [member] = await db.select({ id: users.id }).from(users).where(eq(users.id, id));
    if (!member) throw new HttpError(404, "没有这个成员");
    return c.json((await createReset(db, id, me.id)) satisfies PasswordReset);
  });

  api.get("/resets/:token", async (c) => c.json(await resetStatus(db, c.req.param("token"))));

  api.post("/resets/:token/accept", async (c) => {
    const token = c.req.param("token");
    const body: ResetPasswordBody = { password: newPassword(await jsonBody(c), "password") };
    const result = await redeemReset(db, token, body.password);
    if (!result) {
      const status = await resetStatus(db, token);
      throw new HttpError(410, status.valid ? "这条重置链接刚刚被用掉了" : status.reason);
    }
    for (const id of result.ended) events.closeSession(id);
    return c.json(await signIn(c, db, result.member));
  });

  return api;
}
