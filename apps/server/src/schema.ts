/**
 * 数据表的定义（PRD 6.5 节），Drizzle 的写法。迁移 SQL 由 `pnpm --filter @minibot/server db:generate` 按这个文件生成到
 * `apps/server/drizzle/`，改了表之后要重新生成并一起提交。
 *
 * 几个统一的做法：
 * - 主键是文本。server 生成的用 `randomUUID()`；`machines.id` 是 runner 首次运行时自己生成的；`runs.id` 就是任务 id。
 *   不用 `uuid` 类型：地址里带来的 id 格式不对时，查询只是查不到，不会让数据库报错。
 * - 时间都是 `timestamptz`，读出来是 `Date`；接口里用毫秒时间戳。
 * - 取值只有固定几种的列用文本加 `check`，不用 PostgreSQL 的枚举类型，以后加一种取值只需要改约束。
 * - 删除时的处理：机器 → Bot → 它自己的对话、任务、例行任务逐层级联删除；对话删除时里面的消息和任务一起删。
 *   `messages.author_id` 不设外键：成员或 Bot 被删后，它在群聊里说过的话留着，网页按查不到作者显示。
 * - 机器是否在线不落库，以 hub 里有没有它的连接为准：落库的话 server 异常退出后会留下错的值。
 */
import { randomUUID } from "node:crypto";
import type { Part } from "@minibot/protocol/api";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => text("id").primaryKey().$defaultFn(randomUUID);
const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time("created_at").notNull().defaultNow();

/** 成员。`email` 存的是去掉首尾空白并转成小写后的值，所以唯一约束不区分大小写。 */
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

/** 登录会话。cookie 里的随机串只存 SHA-256，拿到数据库也还原不出 cookie；登出就是删掉这一行。 */
export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: time("expires_at").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** 邀请链接。链接里的随机串只存 SHA-256；`used_at` 有值表示已经用过，一条邀请只能注册一个账号。 */
export const invites = pgTable("invites", {
  tokenHash: text("token_hash").primaryKey(),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  expiresAt: time("expires_at").notNull(),
  usedAt: time("used_at"),
  usedBy: text("used_by").references(() => users.id, { onDelete: "set null" }),
});

/**
 * 重置密码的链接（找回密码）。随机串只存 SHA-256；`user_id` 是给谁重置，成员被删时一起删。
 * `created_by` 是生成它的成员，为空表示是在 server 上用命令 `minibot reset-password` 生成的。
 * `used_at` 有值表示已经用过；`revoked_at` 有值表示作废了（又给同一个人生成了一条、他自己改了密码、或生成它的成员被移除）。
 */
export const passwordResets = pgTable(
  "password_resets",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    expiresAt: time("expires_at").notNull(),
    usedAt: time("used_at"),
    revokedAt: time("revoked_at"),
  },
  (t) => [index("password_resets_user_idx").on(t.userId)],
);

/**
 * 机器。`id` 是 runner 在 `hello` 里报的 `machineId`。`ledger` 是台账副本，`ledger_synced_at` 是它最近一次同步的时间；
 * `last_seen_at` 在连上和断开时更新。
 */
export const machines = pgTable("machines", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  os: text("os").notNull(),
  arch: text("arch").notNull(),
  runnerVersion: text("runner_version").notNull(),
  isHost: boolean("is_host").notNull().default(false),
  ledger: text("ledger").notNull().default(""),
  ledgerSyncedAt: time("ledger_synced_at"),
  lastSeenAt: time("last_seen_at").notNull().defaultNow(),
  createdAt: createdAt(),
});

/**
 * Bot。名称全团队唯一，不区分大小写（`@名称` 要能唯一确定一个 Bot）。`model` 是 `provider/id`，为空时用默认模型；
 * `memory` 是 Bot 记忆副本，`memory_synced_at` 是它最近一次同步的时间。
 */
export const bots = pgTable(
  "bots",
  {
    id: id(),
    name: text("name").notNull(),
    machineId: text("machine_id")
      .notNull()
      .references(() => machines.id, { onDelete: "cascade" }),
    prompt: text("prompt").notNull().default(""),
    model: text("model"),
    memory: text("memory").notNull().default(""),
    memorySyncedAt: time("memory_synced_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("bots_name_unique").on(sql`lower(${t.name})`),
    index("bots_machine_idx").on(t.machineId),
  ],
);

/**
 * 对话。两种，用哪一列有值区分：`bot_id` 有值是这个 Bot 自己的对话（每个 Bot 恰好一个，随 Bot 删除）；
 * `name` 有值是成员建的群聊。两列必须恰好有一列有值。
 */
export const channels = pgTable(
  "channels",
  {
    id: id(),
    botId: text("bot_id")
      .unique()
      .references(() => bots.id, { onDelete: "cascade" }),
    name: text("name"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [check("channels_kind_check", sql`(${t.botId} is null) <> (${t.name} is null)`)],
);

/**
 * 任务：Bot 的一次执行。`id` 就是下发给 runner 的任务 id；`session_id` 决定 runner 接着哪段上下文
 * （成员触发的是对话 id，例行任务每次触发是一个新 id）；`fire_id` 是例行任务的触发标记，成员触发的为空。
 * 四个 `*_tokens` 是这次任务里所有模型请求的用量之和。
 */
export const runs = pgTable(
  "runs",
  {
    id: id(),
    channelId: text("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["running", "succeeded", "failed", "cancelled"] })
      .notNull()
      .default("running"),
    error: text("error"),
    fireId: text("fire_id"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    startedAt: time("started_at").notNull().defaultNow(),
    endedAt: time("ended_at"),
  },
  (t) => [
    check("runs_status_check", sql`${t.status} in ('running', 'succeeded', 'failed', 'cancelled')`),
    index("runs_bot_time_idx").on(t.botId, t.startedAt),
    index("runs_channel_idx").on(t.channelId),
    // 执行中的任务很少：查「这个 Bot 在这个对话里是不是正在执行」和启动时收拾上次没结束的任务都走它。
    index("runs_running_idx")
      .on(t.botId, t.channelId)
      .where(sql`${t.status} = 'running'`),
  ],
);

/**
 * 消息。作者三种：`member`（`author_id` 是成员 id）、`bot`（是 Bot id）、`routine`（例行任务触发时发的指令，
 * `author_id` 是这条例行任务所属的 Bot，另有 `routine_*` 三列）。`routine_name` 是触发时的名称：
 * 一次性的例行任务触发后就删了，消息里要留着名字。`fire_id` 是例行任务的触发标记，同一次触发的指令和各个 Bot 的回复相同。
 * `run_id` 只有 Bot 的回复才有；`parts` 是内容分段，格式就是接口里的 `Part[]`。
 */
export const messages = pgTable(
  "messages",
  {
    id: id(),
    channelId: text("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    authorKind: text("author_kind", { enum: ["member", "bot", "routine"] }).notNull(),
    authorId: text("author_id").notNull(),
    routineId: text("routine_id"),
    routineName: text("routine_name"),
    routineVia: text("routine_via", { enum: ["schedule", "webhook", "manual"] }),
    fireId: text("fire_id"),
    parts: jsonb("parts").$type<Part[]>().notNull().default([]),
    runId: text("run_id")
      .unique()
      .references(() => runs.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    check("messages_author_kind_check", sql`${t.authorKind} in ('member', 'bot', 'routine')`),
    check(
      "messages_routine_check",
      sql`(${t.authorKind} = 'routine') = (${t.routineId} is not null and ${t.routineName} is not null and ${t.routineVia} in ('schedule', 'webhook', 'manual'))`,
    ),
    // 按对话分页取消息：同一毫秒里的多条消息用 id 定先后。
    index("messages_channel_time_idx").on(t.channelId, t.createdAt, t.id),
    index("messages_fire_idx")
      .on(t.fireId)
      .where(sql`${t.fireId} is not null`),
  ],
);

/**
 * 例行任务。触发方式至少有一种：`cron`（定时）、`once_at`（一次性的时间）、`webhook_token`（webhook 链接里的随机串）；
 * `cron` 和 `once_at` 不同时有。`timezone` 为空表示用团队默认时区；`cron_text` 是 Bot 创建时给的中文说法（如「工作日 09:00」）。
 * `webhook_token` 存原文：链接要能在网页上反复复制。`last_fire_id` 是上一次触发的触发标记，用它能找到上一次的结果。
 */
export const routines = pgTable(
  "routines",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    instruction: text("instruction").notNull(),
    cron: text("cron"),
    cronText: text("cron_text"),
    onceAt: time("once_at"),
    timezone: text("timezone"),
    webhookToken: text("webhook_token").unique(),
    channelId: text("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    nextAt: time("next_at"),
    lastAt: time("last_at"),
    lastStatus: text("last_status", { enum: ["running", "succeeded", "failed", "cancelled"] }),
    lastFireId: text("last_fire_id"),
    count: integer("count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "routines_trigger_check",
      sql`(${t.cron} is not null or ${t.onceAt} is not null or ${t.webhookToken} is not null) and not (${t.cron} is not null and ${t.onceAt} is not null)`,
    ),
    index("routines_bot_idx").on(t.botId),
  ],
);

/**
 * 全团队的设置，只有 `id = 1` 这一行，第一次启动时插入。`join_key` 第一次启动时生成，成员在网页上更换时换成新的；`default_model` 为空表示还没选；
 * `host_bot_created` 记录「主机」Bot 是否已经自动建过，建过之后即使被删也不再建（PRD D-8）。
 */
export const settings = pgTable(
  "settings",
  {
    id: integer("id").primaryKey().default(1),
    joinKey: text("join_key").notNull(),
    teamMemory: text("team_memory").notNull().default(""),
    defaultModel: text("default_model"),
    defaultTimezone: text("default_timezone").notNull(),
    hostBotCreated: boolean("host_bot_created").notNull().default(false),
  },
  (t) => [check("settings_single_row_check", sql`${t.id} = 1`)],
);
