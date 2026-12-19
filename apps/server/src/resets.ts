/**
 * 重置密码的链接（找回密码）：生成、查是否还能用、用它设新密码、作废。只管数据，不碰 HTTP；
 * 网页的接口在 `api/password.ts`，server 那台机器上的命令 `minibot reset-password` 在 `cli/reset-password.ts`，两边共用这里。
 *
 * 和邀请链接一样：随机串只在生成时返回一次，数据库里存它的哈希（`auth.ts` 的 `newToken`、`hashToken`），一条只能用一次。
 * 有效期 24 小时。给同一个成员再生成一条时，之前没用过的标成作废（`revoked_at`），不删：打开旧链接时能说清楚它为什么不能用。
 */
import type { Member, PasswordReset, ResetStatus } from "@minibot/protocol/api";
import { and, eq, gt, isNull } from "drizzle-orm";
import { endSessions, hashPassword, hashToken, newToken } from "./auth.ts";
import type { Db } from "#core/db/client.ts";
import { passwordResets, users } from "#core/db/schema/index.ts";

/** 重置链接的有效期，毫秒。 */
export const RESET_TTL = 24 * 3600_000;

// 还能用的链接：没用过、没作废、没过期。
const usable = (now: Date) =>
  and(
    isNull(passwordResets.usedAt),
    isNull(passwordResets.revokedAt),
    gt(passwordResets.expiresAt, now),
  );

/**
 * 作废一个成员还没用过的重置链接。
 * @returns 作废了几条
 */
export async function revokeResets(db: Db, userId: string): Promise<number> {
  const now = new Date();
  const rows = await db
    .update(passwordResets)
    .set({ revokedAt: now })
    .where(and(eq(passwordResets.userId, userId), usable(now)))
    .returning({ tokenHash: passwordResets.tokenHash });
  return rows.length;
}

/**
 * 给一个成员生成一条重置链接，同时作废他之前还没用过的。调用方先确认这个成员存在。
 * @param createdBy 生成它的成员；在 server 上用命令生成时是 `null`
 * @returns 随机串原文和失效时间。数据库里只有哈希，丢了就找不回来
 */
export async function createReset(
  db: Db,
  userId: string,
  createdBy: string | null,
): Promise<PasswordReset> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + RESET_TTL);
  await db.transaction(async (tx) => {
    await revokeResets(tx, userId);
    await tx
      .insert(passwordResets)
      .values({ tokenHash: hashToken(token), userId, createdBy, expiresAt });
  });
  return { token, expiresAt: expiresAt.getTime() };
}

/** 一条重置链接现在能不能用；能用时带上是给哪个成员的。 */
export async function resetStatus(db: Db, token: string): Promise<ResetStatus> {
  const [row] = await db
    .select({
      usedAt: passwordResets.usedAt,
      revokedAt: passwordResets.revokedAt,
      expiresAt: passwordResets.expiresAt,
      member: { id: users.id, name: users.name, email: users.email },
    })
    .from(passwordResets)
    .innerJoin(users, eq(users.id, passwordResets.userId))
    .where(eq(passwordResets.tokenHash, hashToken(token)));
  if (!row) return { valid: false, reason: "重置链接不对，请向发给你的人确认" };
  if (row.usedAt)
    return { valid: false, reason: "这条重置链接已经用过了。忘了新密码的话，请让同事重新生成一条" };
  if (row.revokedAt)
    return {
      valid: false,
      reason:
        "这条重置链接已经作废：之后又生成过新的，或者密码已经改过了。还需要的话，请用最新的那一条或让同事重新生成",
    };
  if (row.expiresAt.getTime() <= Date.now())
    return { valid: false, reason: "这条重置链接已经过期，请让同事重新生成一条" };
  return { valid: true, expiresAt: row.expiresAt.getTime(), member: row.member };
}

/**
 * 用重置链接设新密码：占用这条链接、改密码、让这个成员原有的登录会话全部失效，在一个事务里做完。
 * 两个请求同时用同一条链接时，带着「还能用」的条件更新，只有一个能占到。
 * @param password 已经校验过的新密码
 * @returns 这个成员和被删掉的登录会话的标识（调用方用它们断开 `/ws`）；链接不能用时返回 `undefined`
 */
export async function redeemReset(
  db: Db,
  token: string,
  password: string,
): Promise<{ member: Member; ended: string[] } | undefined> {
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const now = new Date();
    const [claimed] = await tx
      .update(passwordResets)
      .set({ usedAt: now })
      .where(and(eq(passwordResets.tokenHash, hashToken(token)), usable(now)))
      .returning({ userId: passwordResets.userId });
    if (!claimed) return undefined;
    const [member] = await tx
      .update(users)
      .set({ passwordHash })
      .where(eq(users.id, claimed.userId))
      .returning({ id: users.id, name: users.name, email: users.email });
    if (!member) return undefined;
    return { member, ended: await endSessions(tx, member.id) };
  });
}
