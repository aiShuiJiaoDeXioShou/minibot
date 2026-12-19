/**
 * 全团队的设置（`settings` 表里唯一的一行）：加入密钥、团队记忆、默认模型、默认时区。
 * 这一行在第一次启动时插入：加入密钥随机生成，之后只在成员更换时变（`join-key.ts`）；默认时区取 server 这台机器的系统时区。
 */
import type { Db } from "#core/db/client.ts";
import { newJoinKey } from "./join-key.ts";
import { settings } from "#core/db/schema/index.ts";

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
      joinKey: newJoinKey(),
      defaultTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    .onConflictDoNothing();
  const [row] = await db.select().from(settings);
  if (!row) throw new Error("settings 表里没有数据");
  return row;
}

/**
 * 读设置，接口里用它。和 `loadSettings` 的区别是那一行已经有了的时候不再尝试插入。
 * @returns 数据库里现在的值
 */
export async function readSettings(db: Db): Promise<SettingsRow> {
  const [row] = await db.select().from(settings);
  return row ?? loadSettings(db);
}
