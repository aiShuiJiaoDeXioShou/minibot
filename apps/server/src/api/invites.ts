/**
 * 邀请链接的接口（PRD A-1）：`POST /invites` 生成（要登录），`GET /invites/:token` 查是否还能用、
 * `POST /invites/:token/accept` 用它注册并登录（这两个不用登录，拿到链接的人还没有账号）。
 *
 * 规则：一条邀请 7 天内有效，只能注册一个账号。链接里的随机串只在生成时返回一次，数据库里存的是它的哈希。
 */
import type { Invite, InviteStatus } from "@minibot/protocol/api";
import { and, eq, gt, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { createUser, hashToken, newToken } from "../auth.ts";
import type { Db } from "#core/db/client.ts";
import { invites } from "#core/db/schema/index.ts";
import type { ApiDeps } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";
import { parseAccount, signIn } from "./session.ts";

const INVITE_TTL = 7 * 24 * 3600_000;

async function inviteStatus(db: Db, token: string): Promise<InviteStatus> {
  const [row] = await db
    .select()
    .from(invites)
    .where(eq(invites.tokenHash, hashToken(token)));
  if (!row) return { valid: false, reason: "邀请链接不对，请向发给你的人确认" };
  if (row.usedAt) return { valid: false, reason: "这条邀请已经用过了，请让团队里的人重新生成一条" };
  if (row.expiresAt.getTime() <= Date.now())
    return { valid: false, reason: "这条邀请已经过期，请让团队里的人重新生成一条" };
  return { valid: true, expiresAt: row.expiresAt.getTime() };
}

/** 邀请链接的三个接口，挂在 `/api` 下。 */
export function invitesApi({ db, events }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.post("/invites", async (c) => {
    const token = newToken();
    const expiresAt = new Date(Date.now() + INVITE_TTL);
    await db
      .insert(invites)
      .values({ tokenHash: hashToken(token), createdBy: currentMember(c).id, expiresAt });
    return c.json({ token, expiresAt: expiresAt.getTime() } satisfies Invite);
  });

  api.get("/invites/:token", async (c) => c.json(await inviteStatus(db, c.req.param("token"))));

  api.post("/invites/:token/accept", async (c) => {
    const token = c.req.param("token");
    const account = parseAccount(await jsonBody(c));
    const status = await inviteStatus(db, token);
    if (!status.valid) throw new HttpError(410, status.reason);
    const member = await db.transaction(async (tx) => {
      const created = await createUser(tx, account);
      // 抛错会回滚事务：邮箱重复时邀请没有被占用，换个邮箱还能再用。
      if (!created) throw new HttpError(409, "这个邮箱已经注册过了，请直接登录");
      const now = new Date();
      // 带着「还没用过」的条件更新：两个人同时用同一条邀请时只有一个能更新到，另一个的账号随事务回滚。
      const claimed = await tx
        .update(invites)
        .set({ usedAt: now, usedBy: created.id })
        .where(
          and(
            eq(invites.tokenHash, hashToken(token)),
            isNull(invites.usedAt),
            gt(invites.expiresAt, now),
          ),
        )
        .returning({ tokenHash: invites.tokenHash });
      if (claimed.length === 0) throw new HttpError(410, "这条邀请刚刚被别人用掉了");
      return created;
    });
    events.publish({ type: "changed", resource: "members" });
    return c.json(await signIn(c, db, member));
  });

  return api;
}
