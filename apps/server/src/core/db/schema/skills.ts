/**
 * 技能的表（D4，Agent Skills 约定）：技能和它的文件。`owner_bot_id` 为空是团队共享的，有值是那个 Bot 自己的，随 Bot 删除。
 */
import { sql } from "drizzle-orm";
import { boolean, integer, pgTable, primaryKey, text, uniqueIndex } from "drizzle-orm/pg-core";
import { bots } from "./bots.ts";
import { bytea, createdAt, id, time } from "./columns.ts";

/**
 * 技能（D4，Agent Skills 约定）。`owner_bot_id` 为空是团队共享的。`name`、`description` 取自 `SKILL.md` 的 frontmatter，
 * 存一份是为了列表和下发任务时不用解析文件；`SKILL.md` 本身和别的文件都在 `skill_files` 里。
 * `size` 是全部文件的字节数之和；`updated_by` 是最后安装（覆盖）它的 Bot。覆盖安装时这一行保留（id 不变），文件整批换掉。
 * 同一归属下名称唯一，用 `coalesce(owner_bot_id, '')` 建唯一索引（PostgreSQL 的唯一约束里两个空值不算相等）。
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
