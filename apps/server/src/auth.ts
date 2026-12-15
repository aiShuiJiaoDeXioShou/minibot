/**
 * 账号的密码和登录会话（PRD A-1），只管数据，不碰 HTTP：cookie 的读写在 `api/http.ts`。
 *
 * - 密码用 Node 自带的 scrypt，每个密码一份随机的盐，存成 `scrypt:<盐>:<哈希>`（十六进制）。
 * - 登录会话是一个随机串：原文只在 cookie 里，数据库存它的 SHA-256。有效期 30 天，剩下不到一半时用到它就续满，
 *   所以经常用的人不会被登出，放着不用 30 天后失效。
 * - 邀请链接里的随机串和会话的随机串用同一对函数生成和取哈希。
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { AccountBody, Member } from "@minibot/protocol/api";
import { and, eq, lt, ne } from "drizzle-orm";
import type { Db } from "./db.ts";
import { sessions, users } from "./schema.ts";

/** 登录会话的 cookie 名。 */
export const SESSION_COOKIE = "minibot_session";

/** 登录会话的有效期，毫秒。 */
export const SESSION_TTL = 30 * 24 * 3600_000;

const KEY_LENGTH = 64;

function derive(password: string, salt: Buffer, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, length, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

/** 算出要存进数据库的密码哈希。同一个密码每次的结果不同（盐是随机的）。 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, KEY_LENGTH);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

/**
 * 密码和存着的哈希是否对得上。
 * @param stored `hashPassword` 的结果；格式不认识时返回 `false`，不抛错
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, key] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "hex");
  const actual = await derive(password, Buffer.from(salt, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

/** 生成一个随机串，用作会话 cookie 的值或邀请链接里的那一段。只含字母、数字、`-`、`_`。 */
export const newToken = (): string => randomBytes(32).toString("base64url");

/** 随机串的 SHA-256。数据库里只存它。 */
export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

/** 邮箱统一成去掉首尾空白的小写，存和查都用它，这样登录时不区分大小写。 */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/**
 * 建一个账号。
 * @param account 已经校验过的内容；`email` 在这里统一成小写
 * @returns 新成员；邮箱已经被注册时返回 `undefined`，不抛错（在事务里用时不会让事务失败）
 */
export async function createUser(db: Db, account: AccountBody): Promise<Member | undefined> {
  const [row] = await db
    .insert(users)
    .values({
      name: account.name,
      email: normalizeEmail(account.email),
      passwordHash: await hashPassword(account.password),
    })
    .onConflictDoNothing()
    .returning({ id: users.id, name: users.name, email: users.email });
  return row;
}

/**
 * 按邮箱和密码找成员。
 * @returns 邮箱没注册或密码不对时返回 `undefined`，不区分是哪一种
 */
export async function checkLogin(
  db: Db,
  email: string,
  password: string,
): Promise<Member | undefined> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizeEmail(email)));
  if (!row || !(await verifyPassword(password, row.passwordHash))) return undefined;
  return { id: row.id, name: row.name, email: row.email };
}

/**
 * 给成员开一个登录会话，顺手删掉所有成员已经过期的会话。
 * @returns 要写进 cookie 的随机串。数据库里只有它的哈希，丢了就找不回来
 */
export async function createSession(db: Db, userId: string): Promise<string> {
  const now = Date.now();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date(now)));
  const token = newToken();
  await db
    .insert(sessions)
    .values({ tokenHash: hashToken(token), userId, expiresAt: new Date(now + SESSION_TTL) });
  return token;
}

// 从 Cookie 请求头里取出会话的随机串。随机串只含不需要转义的字符，不用解码。
function tokenFrom(cookieHeader: string | undefined): string | undefined {
  const prefix = `${SESSION_COOKIE}=`;
  const pair = cookieHeader?.split(/;\s*/).find((p) => p.startsWith(prefix));
  return pair?.slice(prefix.length) || undefined;
}

/**
 * 一个有效的登录会话。`id` 是它的标识（cookie 里随机串的哈希，可以放心留在内存里和日志里），`/ws` 用它区分连接属于哪个登录会话；
 * `renewed` 为真表示这次把有效期续满了，调用方应该把 cookie 也重新写一次。
 */
export type Session = { id: string; member: Member; token: string; renewed: boolean };

/**
 * 按请求带来的 cookie 找登录会话。HTTP 接口和 `/ws` 握手都用它。
 * @param cookieHeader 请求头 `Cookie` 的原文
 * @returns 没带 cookie、会话不存在（已登出）或已过期时返回 `undefined`
 */
export async function findSession(
  db: Db,
  cookieHeader: string | undefined,
): Promise<Session | undefined> {
  const token = tokenFrom(cookieHeader);
  if (!token) return undefined;
  const tokenHash = hashToken(token);
  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, tokenHash));
  const now = Date.now();
  if (!row || row.expiresAt.getTime() <= now) return undefined;
  const renewed = row.expiresAt.getTime() - now < SESSION_TTL / 2;
  if (renewed)
    await db
      .update(sessions)
      .set({ expiresAt: new Date(now + SESSION_TTL) })
      .where(eq(sessions.tokenHash, tokenHash));
  const member = { id: row.id, name: row.name, email: row.email };
  return { id: tokenHash, member, token, renewed };
}

/** 让请求带来的那个登录会话失效（登出）。没带 cookie 或会话本来就不存在时什么都不做。 */
export async function deleteSession(db: Db, cookieHeader: string | undefined): Promise<void> {
  const token = tokenFrom(cookieHeader);
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/**
 * 让一个成员的登录会话全部失效（改密码、重置密码、被移除时）。只删数据库里的行，已经连着的 `/ws` 要调用方
 * 用返回的标识逐个 `events.closeSession`。
 * @param keep 留下的那一个会话的标识（`Session.id`），改自己的密码时是当前这个；不传就全部删掉
 * @returns 被删掉的会话的标识
 */
export async function endSessions(db: Db, userId: string, keep?: string): Promise<string[]> {
  const rows = await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), keep ? ne(sessions.tokenHash, keep) : undefined))
    .returning({ id: sessions.tokenHash });
  return rows.map((row) => row.id);
}
