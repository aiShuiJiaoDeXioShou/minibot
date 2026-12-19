/**
 * 文件的表：存在 server 上的文件的元数据，以及引用文件的成果（D2）和消息附件（D7）。
 * 文件的内容存在 `<数据目录>/files/` 下，表里只有元数据（存取经 `features/files/files.service.ts`）。`deliverables` 和 `message_attachments` 的行被级联删掉之后，
 * 没有人引用的文件由 `sweepOrphans` 清掉（连同磁盘上的内容），所以删 Bot、删对话时不用逐个删文件。
 */
import { index, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { users } from "./account.ts";
import { bots } from "./bots.ts";
import { channels, messages, runs } from "./chats.ts";
import { createdAt, id } from "./columns.ts";

/**
 * 存在 server 上的文件的元数据（成果、附件共用，D2、D7）。内容在 `<数据目录>/files/<id 的前两个字符>/<id>`，存取都经 `features/files/files.service.ts`。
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
