/**
 * 账号用到的密码哈希和随机串，纯函数，不碰数据库。
 *
 * - 密码用 Node 自带的 scrypt，每个密码一份随机的盐，存成 `scrypt:<盐>:<哈希>`（十六进制）。
 * - 登录会话、邀请链接、重置链接里的随机串用同一对函数生成和取哈希：原文只在 cookie 或链接里，数据库只存 SHA-256。
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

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

/** 生成一个随机串，用作会话 cookie 的值或邀请、重置链接里的那一段。只含字母、数字、`-`、`_`。 */
export const newToken = (): string => randomBytes(32).toString("base64url");

/** 随机串的 SHA-256。数据库里只存它；登录会话的标识（`Session.id`）也是它。 */
export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");
