/**
 * 数据表的定义（PRD 6.5 节），Drizzle 的写法。迁移 SQL 由 `pnpm --filter @minibot/server db:generate` 按这个文件生成到
 * `apps/server/drizzle/`，改了表之后要重新生成并一起提交。
 *
 * 几个统一的做法：
 * - 主键是文本。server 生成的用 `randomUUID()`；`machines.id` 是 runner 首次运行时自己生成的；`runs.id` 就是任务 id。
 *   不用 `uuid` 类型：地址里带来的 id 格式不对时，查询只是查不到，不会让数据库报错。
 * - 时间都是 `timestamptz`，读出来是 `Date`；接口里用毫秒时间戳。
 * - 取值只有固定几种的列用文本加 `check`，不用 PostgreSQL 的枚举类型，以后加一种取值只需要改约束。
 * - 删除时的处理：机器被移除时上面的 Bot 不删，`bots.machine_id` 置空（D1）；Bot → 它自己的对话、任务、例行任务、成果、
 *   它自己的技能和连接逐层级联删除；对话删除时里面的消息和任务一起删。
 *   `messages.author_id` 不设外键：成员或 Bot 被删后，它在群聊里说过的话留着，网页按查不到作者显示。
 * - 文件（成果、附件）的内容存在 `<数据目录>/files/` 下，表里只有元数据（`files`，存取在 `files.ts`）。引用文件的是
 *   `deliverables` 和 `message_attachments`；这两张表的行被级联删掉之后，没有人引用的文件由 `files.ts` 的 `sweepOrphans` 清掉
 *   （连同磁盘上的内容），所以删 Bot、删对话时不用逐个删文件。
 * - 技能和连接的归属：`owner_bot_id` 为空是团队共享的，有值是那个 Bot 自己的。同一归属下名称唯一，用 `coalesce(owner_bot_id, '')`
 *   建唯一索引（PostgreSQL 的唯一约束里两个空值不算相等）。
 * - 机器是否在线不落库，以 hub 里有没有它的连接为准：落库的话 server 异常退出后会留下错的值。
 */
import { randomUUID } from "node:crypto";
import type { Thinking } from "@minibot/protocol";
import type { Part } from "@minibot/protocol/api";
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => text("id").primaryKey().$defaultFn(randomUUID);
const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time("created_at").notNull().defaultNow();

// 二进制内容（技能里的文件）。Drizzle 没有现成的 bytea 列，读写都是 Buffer。
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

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
 * `last_seen_at` 在连上和断开时更新。`credential_hash` 是这台机器的机器凭证的 SHA-256（十六进制），凭证本身只在加入时发给 runner 一次，
 * 不存；行删掉（移除机器）凭证就作废了。
 */
export const machines = pgTable("machines", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  os: text("os").notNull(),
  arch: text("arch").notNull(),
  runnerVersion: text("runner_version").notNull(),
  isHost: boolean("is_host").notNull().default(false),
  credentialHash: text("credential_hash").notNull(),
  ledger: text("ledger").notNull().default(""),
  ledgerSyncedAt: time("ledger_synced_at"),
  lastSeenAt: time("last_seen_at").notNull().defaultNow(),
  createdAt: createdAt(),
});

/**
 * Bot。名称全团队唯一，不区分大小写（`@名称` 要能唯一确定一个 Bot）。`model` 是 `provider/id`，为空时用默认模型；
 * `machine_id` 是它现在在哪台机器上干活，为空是「没有机器」（D1）。`memory` 是 Bot 记忆的主本（D1），
 * `memory_updated_at` 是 runner 最近一次报回改动的时间。`avatar_shape`、`avatar_color` 是新建时选的头像，
 * 两列同时有值或同时为空；为空的是加这两列之前建的 Bot，网页按 id 算头像。`thinking` 是思考强度（`THINKING_LEVELS` 之一），
 * 只由接口写入，接口已经校验过；加这一列之前就有的 Bot 是 `off`。
 */
export const bots = pgTable(
  "bots",
  {
    id: id(),
    name: text("name").notNull(),
    machineId: text("machine_id").references(() => machines.id, { onDelete: "set null" }),
    prompt: text("prompt").notNull().default(""),
    model: text("model"),
    thinking: text("thinking").$type<Thinking>().notNull().default("off"),
    memory: text("memory").notNull().default(""),
    memoryUpdatedAt: time("memory_updated_at"),
    avatarShape: text("avatar_shape"),
    avatarColor: integer("avatar_color"),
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
 * `machine_id` 是任务在哪台机器上执行的：Bot 会换机器（D1），机器列表里「最近一次任务」按它算；机器被移除时置空。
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
    machineId: text("machine_id").references(() => machines.id, { onDelete: "set null" }),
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
    index("runs_machine_time_idx").on(t.machineId, t.startedAt),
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
 * 团队记忆由 Bot 用 `team_memory` 工具改（D6）：`team_memory_updated_at` 是最后一次改的时间，`team_memory_updated_by` 是改它的 Bot，
 * 那个 Bot 被删后置空、时间留着。
 */
export const settings = pgTable(
  "settings",
  {
    id: integer("id").primaryKey().default(1),
    joinKey: text("join_key").notNull(),
    teamMemory: text("team_memory").notNull().default(""),
    teamMemoryUpdatedAt: time("team_memory_updated_at"),
    teamMemoryUpdatedBy: text("team_memory_updated_by").references(() => bots.id, {
      onDelete: "set null",
    }),
    defaultModel: text("default_model"),
    defaultTimezone: text("default_timezone").notNull(),
    hostBotCreated: boolean("host_bot_created").notNull().default(false),
  },
  (t) => [check("settings_single_row_check", sql`${t.id} = 1`)],
);

/**
 * 存在 server 上的文件的元数据（成果、附件共用，D2、D7）。内容在 `<数据目录>/files/<id 的前两个字符>/<id>`，存取都经 `files.ts`。
 * `name` 是原来的文件名（只用于显示和下载时的文件名，不拼进磁盘路径）；`mime` 是内容类型；`size` 是字节数（上限 20 MB，`integer` 够用）。
 * `uploaded_by` 是上传附件的成员，成果是空的。没有被 `deliverables` 或 `message_attachments` 引用的文件会被 `sweepOrphans` 删掉。
 */
export const files = pgTable("files", {
  id: id(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  uploadedBy: text("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

/**
 * 成果（D2）：Bot 用 `deliver` 交付的文件。随 Bot 删除；所在的对话、消息、任务被删时那几列置空，成果还在。
 * 删一份成果就是删这一行，文件由 `sweepOrphans` 随后清掉（或删除接口自己顺手删掉）。
 */
export const deliverables = pgTable(
  "deliverables",
  {
    id: id(),
    fileId: text("file_id")
      .notNull()
      .unique()
      .references(() => files.id, { onDelete: "cascade" }),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    channelId: text("channel_id").references(() => channels.id, { onDelete: "set null" }),
    messageId: text("message_id").references(() => messages.id, { onDelete: "set null" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("deliverables_bot_time_idx").on(t.botId, t.createdAt),
    index("deliverables_time_idx").on(t.createdAt),
  ],
);

/** 消息的附件（D7）：一条消息最多 10 个，`position` 是显示的顺序（从 0 起）。一个文件只能属于一条消息。随消息删除。 */
export const messageAttachments = pgTable(
  "message_attachments",
  {
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    fileId: text("file_id")
      .notNull()
      .unique()
      .references(() => files.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.position] })],
);

/**
 * 每个成员每条对话读到哪里（D3）。`message_id` 是读到的那条消息，`read_at` 是那条消息的 `created_at`（抄一份，比较未读时不用再连表）；
 * 只往后推。成员或对话被删时一起删；那条消息被删时 `message_id` 置空，`read_at` 照旧有效。
 */
export const chatReads = pgTable(
  "chat_reads",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channelId: text("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    messageId: text("message_id").references(() => messages.id, { onDelete: "set null" }),
    readAt: time("read_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channelId] })],
);

/**
 * 技能（D4，Agent Skills 约定）。`owner_bot_id` 为空是团队共享的。`name`、`description` 取自 `SKILL.md` 的 frontmatter，
 * 存一份是为了列表和下发任务时不用解析文件；`SKILL.md` 本身和别的文件都在 `skill_files` 里。
 * `size` 是全部文件的字节数之和；`updated_by` 是最后安装（覆盖）它的 Bot。覆盖安装时这一行保留（id 不变），文件整批换掉。
 */
export const skills = pgTable(
  "skills",
  {
    id: id(),
    ownerBotId: text("owner_bot_id").references(() => bots.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull(),
    size: integer("size").notNull().default(0),
    updatedBy: text("updated_by").references(() => bots.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("skills_owner_name_unique").on(sql`coalesce(${t.ownerBotId}, '')`, t.name)],
);

/**
 * 技能里的文件（含 `SKILL.md`）。内容直接存在数据库里：一条技能最多 20 MB，整批替换要在一个事务里完成，
 * 不和成果、附件共用 `files/` 目录。`path` 是相对技能文件夹、用 `/` 分隔的路径；`executable` 是有没有执行权限。
 */
export const skillFiles = pgTable(
  "skill_files",
  {
    skillId: text("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    size: integer("size").notNull(),
    executable: boolean("executable").notNull().default(false),
    content: bytea("content").notNull(),
  },
  (t) => [primaryKey({ columns: [t.skillId, t.path] })],
);

/**
 * 连接（MCP，D5）。`owner_bot_id` 为空是团队共享的。`transport` 是 `http`（`url`、`headers`）或 `stdio`（`command`、`args`、`env`），
 * 用不到的那几列为空。请求头和环境变量存 Bot 写的原文（可能含 `${secret:…}`、`${env:…}`），凭证的值不在这张表里，在 `connection_secrets`，
 * 所以列出连接的接口整行读出来也不会带出凭证。是否连上、出错原因不落库（和机器是否在线一样），以 server 进程里的连接为准；
 * `tools` 是最近一次连上时它提供的工具（`[{ name, description }]`），断开或停用后仍然显示。
 */
export const connections = pgTable(
  "connections",
  {
    id: id(),
    ownerBotId: text("owner_bot_id").references(() => bots.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    transport: text("transport", { enum: ["http", "stdio"] }).notNull(),
    url: text("url"),
    headers: jsonb("headers").$type<Record<string, string>>().notNull().default({}),
    command: text("command"),
    args: jsonb("args").$type<string[]>().notNull().default([]),
    env: jsonb("env").$type<Record<string, string>>().notNull().default({}),
    enabled: boolean("enabled").notNull().default(true),
    tools: jsonb("tools").$type<{ name: string; description?: string }[]>().notNull().default([]),
    updatedBy: text("updated_by").references(() => bots.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("connections_transport_check", sql`${t.transport} in ('http', 'stdio')`),
    check(
      "connections_transport_fields_check",
      sql`(${t.transport} = 'http') = (${t.url} is not null) and (${t.transport} = 'stdio') = (${t.command} is not null)`,
    ),
    uniqueIndex("connections_owner_name_unique").on(sql`coalesce(${t.ownerBotId}, '')`, t.name),
  ],
);

/**
 * 成员填的凭证（D5 的 `${secret:NAME}`）。和连接的其他设置分开存，列出连接时只读名称和谁填的，不读 `value`。
 * `value` 是明文（PRD 第 5 节：不做安全隔离；数据库本身就只有 server 能连）。`filled_by` 是填的成员，被删后置空。
 * 只有填过的才有一行；连接引用了、还没有行的就是「还缺的凭证」。
 */
export const connectionSecrets = pgTable(
  "connection_secrets",
  {
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    value: text("value").notNull(),
    filledBy: text("filled_by").references(() => users.id, { onDelete: "set null" }),
    filledAt: time("filled_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.connectionId, t.name] })],
);
