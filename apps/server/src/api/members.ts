/**
 * 成员的接口：`GET /members` 列出，`DELETE /members/:id` 移除。所有成员权限相同（PRD A-2），所以没有角色，
 * 任何成员都能移除别人，只是不能移除自己：最后一个人把自己移除，团队就没人能登录了。
 *
 * 移除时在一个事务里：删掉他的登录会话，作废他生成的、还没用过的邀请和重置链接（离开的人手里不该还留着能进来的链接），
 * 再删账号。他给别人的重置链接、他自己的重置链接由外键处理掉。他在对话里说过的话留着，网页按查不到的成员显示。
 * 事务提交后断开他的 `/ws`，他的网页随后回到登录页。
 */
import type { Member, Ok } from "@minibot/protocol/api";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { endSessions } from "../auth.ts";
import { invites, passwordResets, users } from "#core/db/schema/index.ts";
import type { ApiDeps } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";

/** 成员的接口，挂在 `/api` 下。 */
export function membersApi({ db, events }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/members", async (c) => {
    const rows = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .orderBy(asc(users.createdAt), asc(users.id));
    return c.json(rows satisfies Member[]);
  });

  api.delete("/members/:id", async (c) => {
    const id = c.req.param("id");
    if (id === currentMember(c).id)
      throw new HttpError(409, "不能移除自己。要离开团队，请让别的成员来移除你");
    const ended = await db.transaction(async (tx) => {
      const sessionIds = await endSessions(tx, id);
      await tx.delete(invites).where(and(eq(invites.createdBy, id), isNull(invites.usedAt)));
      await tx
        .delete(passwordResets)
        .where(and(eq(passwordResets.createdBy, id), isNull(passwordResets.usedAt)));
      const removed = await tx.delete(users).where(eq(users.id, id)).returning({ id: users.id });
      if (removed.length === 0) throw new HttpError(404, "没有这个成员");
      return sessionIds;
    });
    for (const sessionId of ended) events.closeSession(sessionId);
    events.publish({ type: "changed", resource: "members" });
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
