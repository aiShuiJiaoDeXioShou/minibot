/**
 * 全团队的设置（`settings` 表里唯一的一行）：加入密钥、团队记忆、默认模型、默认时区。
 * 这一行在第一次启动时插入：加入密钥随机生成，之后不再变；默认时区取 server 这台机器的系统时区。
 */
import { randomBytes } from "node:crypto";
import type { Db } from "./db.ts";
import { settings } from "./schema.ts";

/** `settings` 表的那一行。 */
export type SettingsRow = typeof settings.$inferSelect;

/**
 * 读设置；还没有那一行时先插入。多个进程同时第一次启动也只会插入一行，读到的是同一把加入密钥。
 * @returns 数据库里现在的值
 */
export async function loadSettings(db: Db): Promise<SettingsRow> {
  await db
    .insert(settings)
    .values({
      joinKey: randomBytes(16).toString("hex"),
      defaultTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    .onConflictDoNothing();
  const [row] = await db.select().from(settings);
  if (!row) throw new Error("settings 表里没有数据");
  return row;
}
