/**
 * 技能（D4）：`skill` 工具的管理动作（`install`、`list`、`remove`、`move`）在 server 这边的处理函数、按 Agent Skills 的规则校验、
 * 任务下发时这个 Bot 能用的技能清单、runner 取用时给的全部文件，以及网页只读接口用的查询。
 * 存在 `skills`、`skill_files` 两张表里；接口在 `api/skills.ts`，`skill` 的 `call` 经 `calls.ts` 交到 `createSkills` 的 `handle`。
 *
 * 几个不明显的选择：
 * - 规则（PRD S-1、S-2）在 `checkSkill` 里一次查完，违反几条就列几条，Bot 一次就能改对。Claude 的两条额外限制
 *   （`name` 不含 `anthropic`、`claude`，`name` 和 `description` 里没有 `<`、`>`）和「`SKILL.md` 太长」只提醒、不拒绝。
 * - frontmatter 用 `yaml` 包解析（多行、折叠、引号、映射都按 YAML 的规矩），只读约定的几个字段；
 *   约定以外的字段不解释，原文留在 `SKILL.md` 里，网页详情里显示的也是原文。`metadata` 的值不是字符串时只提醒：
 *   规范写的是字符串到字符串的映射，但现成的技能里常见 `version: 1.0` 这种写法，拒绝了就不能「原样装进来」。
 * - 上传（`saveUpload`）和安装（`install` 的 `call`）是两步：上传的内容先放在进程内存里，只认上传它的那个任务，
 *   装上或过了 `UPLOAD_TTL` 就丢掉；server 重启后自然失效，Bot 重新 `install` 一次即可。
 * - 同名时 Bot 自己的优先（S-3），`jobSkills`、`list`、取用、`remove`、`move` 不写归属时都按这个顺序找。
 * - 一个 Bot 只能碰团队共享的和它自己的：所有查询都带着 `source.botId`，别的 Bot 自己的技能它连名字都查不到。
 */
import { randomUUID } from "node:crypto";
import {
  type JobSkill,
  type OwnerArg,
  SKILL_FILE_MAX_BYTES,
  SKILL_FILES_MAX,
  SKILL_MAX_BYTES,
  type SkillArgs,
  type SkillBundle,
} from "@minibot/protocol";
import type { Owner, Skill, SkillDetail, SkillFile, SkillFileContent } from "@minibot/protocol/api";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { parseDocument } from "yaml";
import { byBytes, type Db, pgErrorCode } from "#core/db/client.ts";
import type { Events } from "#core/ws/events.ts";
import type { CallReply, CallSource } from "#core/hub/hub.ts";
import { bots, skillFiles, skills } from "#core/db/schema/index.ts";

/** 一个解码过的技能文件。`path` 已经过 `pathProblem` 的检查。 */
export type UploadFile = { path: string; executable: boolean; content: Buffer };

/** 上传上来、还没装上的一个技能文件夹。`folder` 是机器上文件夹的名字（runner 给的）。 */
export type SkillUpload = { folder?: string; files: UploadFile[] };

// `checkSkill` 通过时的结果。`warnings` 是只提醒、不拒绝的问题。
type CheckedSkill = {
  ok: true;
  name: string;
  description: string;
  warnings: string[];
};

/** `checkSkill` 的结果：通过，或者违反了哪几条规则（每条一句，给模型看）。 */
export type SkillCheck = CheckedSkill | { ok: false; problems: string[] };

const NAME_MAX = 64;
const DESCRIPTION_MAX = 1024;
const COMPATIBILITY_MAX = 500;
const PATH_MAX = 512;
// 规范建议 `SKILL.md` 不超过 500 行、正文不超过约 5000 token。
const SKILL_MD_LINES = 500;
const BODY_TOKENS = 5000;
// 网页上看一个文件最多给多少字节（`SkillFileContent` 的约定）。
const PREVIEW_MAX = 1024 * 1024;
// 列表里判断「是不是文本」只看开头这么多字节，不把整个文件读出来。
const SNIFF_BYTES = 4096;

const UPLOAD_TTL = 3600_000;
// 内存里最多同时放这么多字节的上传，超过时丢掉最早的。
const UPLOADS_MAX_BYTES = 64 * 1024 * 1024;

/** 归属在给模型看的文字里怎么说。 */
const ownerText = (owner: OwnerArg) => (owner === "team" ? "团队共享的" : "你自己的");

const kb = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

// ---- 规则 ----

/**
 * 检查技能里一个文件的路径（相对技能文件夹，用 `/` 分隔）。
 * @returns 违反的规则（一句中文，给模型看）；合法时返回 `undefined`
 */
export function pathProblem(path: string): string | undefined {
  if (path === "") return "有一个文件的路径是空的";
  if (path.length > PATH_MAX) return `路径「${path.slice(0, 80)}…」超过 ${PATH_MAX} 个字符`;
  if (path.includes("\0")) return `路径「${path}」里有 0 字节`;
  if (path.includes("\\")) return `路径「${path}」里有反斜杠，要用 / 分隔`;
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path))
    return `路径「${path}」是绝对路径，要写相对技能文件夹的路径`;
  const segments = path.split("/");
  if (segments.some((s) => s === "..")) return `路径「${path}」里有 ..，不能指到技能文件夹外面`;
  if (segments.some((s) => s === "" || s === ".")) return `路径「${path}」里有空的一段或 .`;
  return undefined;
}

/**
 * 把 `SKILL.md` 拆成 frontmatter 和正文。文件要以一行 `---` 开头，到下一行 `---` 为止是 frontmatter（YAML）。
 * 开头的 BOM 和 Windows 的换行都认。
 * @returns `frontmatter` 是两行 `---` 之间的原文，`body` 是之后的正文；没有 frontmatter 时返回 `undefined`
 */
export function splitSkillMd(text: string): { frontmatter: string; body: string } | undefined {
  const source = text.replace(/^﻿/, "");
  const match = /^---[ \t]*\r?\n([\s\S]*?)(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match) return undefined;
  return { frontmatter: match[1]!, body: source.slice(match[0].length) };
}

// 粗略估算 token 数：中日韩文字一个字算一个，别的按 4 个字符一个。只用来决定要不要提醒。
function roughTokens(text: string): number {
  const cjk = text.match(/[　-鿿가-힯豈-﫿]/g)?.length ?? 0;
  return cjk + Math.ceil((text.length - cjk) / 4);
}

// 能按 UTF-8 解码、没有 0 字节的才算文本。`partial` 为真时 `bytes` 只是文件开头，末尾被切开的半个字符不算错。
function isText(bytes: Uint8Array, partial = false): boolean {
  if (bytes.includes(0)) return false;
  try {
    // 每次新建解码器：`stream: true` 会在解码器里留下没解完的半个字符。
    new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: partial });
    return true;
  } catch {
    // 不是合法的 UTF-8，按二进制处理
    return false;
  }
}

/**
 * 按 PRD S-1、S-2 检查一个上传上来的技能文件夹。违反的规则一次全部列出来，不在第一条就停。
 * 大小和文件数的上限在上传时已经挡过，这里再查一遍，所以也能直接用来检查任何来源的技能。
 * @returns 通过时带上 `name`、`description` 和只提醒不拒绝的问题；不通过时带上每一条违反的规则
 */
export function checkSkill(upload: SkillUpload): SkillCheck {
  const problems: string[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const file of upload.files) {
    const problem = pathProblem(file.path);
    if (problem) problems.push(problem);
    if (seen.has(file.path)) problems.push(`路径「${file.path}」重复`);
    seen.add(file.path);
    total += file.content.length;
    if (file.content.length > SKILL_FILE_MAX_BYTES)
      problems.push(
        `文件「${file.path}」有 ${kb(file.content.length)}，单个文件最多 ${kb(SKILL_FILE_MAX_BYTES)}`,
      );
  }
  if (upload.files.length > SKILL_FILES_MAX)
    problems.push(`有 ${upload.files.length} 个文件，一条技能最多 ${SKILL_FILES_MAX} 个`);
  if (total > SKILL_MAX_BYTES)
    problems.push(`全部文件合计 ${kb(total)}，一条技能最多 ${kb(SKILL_MAX_BYTES)}`);

  const skillMd = upload.files.find((file) => file.path === "SKILL.md");
  if (!skillMd) {
    const other = upload.files.find((file) => file.path.toLowerCase() === "skill.md");
    problems.push(
      other
        ? `文件夹最外层要有 SKILL.md（全大写），现在是「${other.path}」`
        : "文件夹最外层没有 SKILL.md",
    );
    return { ok: false, problems };
  }
  if (!isText(skillMd.content)) {
    problems.push("SKILL.md 要是 UTF-8 编码的文本");
    return { ok: false, problems };
  }
  const split = splitSkillMd(skillMd.content.toString("utf8"));
  if (!split) {
    problems.push(
      "SKILL.md 要以 YAML frontmatter 开头：第一行是 ---，接着是 name、description 等字段，再一行 --- 结束",
    );
    return { ok: false, problems };
  }
  const doc = parseDocument(split.frontmatter, { uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length > 0) {
    problems.push(`frontmatter 不是合法的 YAML：${doc.errors[0]!.message.split("\n")[0]}`);
    return { ok: false, problems };
  }
  const data: unknown = doc.toJS();
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    problems.push("frontmatter 要是 YAML 的映射（key: value 的形式）");
    return { ok: false, problems };
  }
  const fields = data as Record<string, unknown>;

  const name = fields.name;
  if (name === undefined || name === null || name === "") problems.push("frontmatter 缺少 name");
  else if (typeof name !== "string") problems.push("name 要是字符串");
  else {
    if (name.length > NAME_MAX) problems.push(`name 有 ${name.length} 个字符，最多 ${NAME_MAX} 个`);
    if (!/^[a-z0-9-]*$/.test(name))
      problems.push(`name「${name}」只能用小写字母 a-z、数字 0-9 和连字符 -`);
    if (name.startsWith("-") || name.endsWith("-"))
      problems.push(`name「${name}」不能以连字符开头或结尾`);
    if (name.includes("--")) problems.push(`name「${name}」里不能有连续的连字符 --`);
    if (upload.folder !== undefined && upload.folder !== name)
      problems.push(
        `name「${name}」要和所在的文件夹同名，文件夹现在叫「${upload.folder}」：改 name 或者把文件夹改名`,
      );
    if (/anthropic|claude/.test(name))
      warnings.push(
        `name 里有 anthropic 或 claude：minibot 和 Claude Code 照常能用，但上传到 Claude 的 API 或 claude.ai 时会被拒绝`,
      );
  }

  const description = fields.description;
  if (
    description === undefined ||
    description === null ||
    (typeof description === "string" && description.trim() === "")
  )
    problems.push("frontmatter 缺少 description：写清楚这条技能做什么、什么时候用");
  else if (typeof description !== "string") problems.push("description 要是字符串");
  else if (description.length > DESCRIPTION_MAX)
    problems.push(`description 有 ${description.length} 个字符，最多 ${DESCRIPTION_MAX} 个`);

  if ([name, description].some((v) => typeof v === "string" && /[<>]/.test(v)))
    warnings.push(
      "name 或 description 里有 < 或 >：上传到 Claude 的 API 或 claude.ai 时会被当成 XML 标签拒绝",
    );

  if ("license" in fields && typeof fields.license !== "string")
    problems.push("license 要是字符串（许可证名或附带的许可证文件名）");
  if ("compatibility" in fields) {
    const c = fields.compatibility;
    if (typeof c !== "string" || c.trim() === "") problems.push("compatibility 要是非空的字符串");
    else if (c.length > COMPATIBILITY_MAX)
      problems.push(`compatibility 有 ${c.length} 个字符，最多 ${COMPATIBILITY_MAX} 个`);
  }
  if ("metadata" in fields) {
    const m = fields.metadata;
    if (typeof m !== "object" || m === null || Array.isArray(m))
      problems.push("metadata 要是字符串到字符串的映射（key: value）");
    else if (Object.values(m).some((v) => typeof v !== "string"))
      warnings.push(
        "metadata 里有不是字符串的值：规范要求都是字符串，别的工具可能不认，可以给值加上引号",
      );
  }
  if ("allowed-tools" in fields && typeof fields["allowed-tools"] !== "string")
    problems.push("allowed-tools 要是一个用空格分隔的字符串");

  const lines = skillMd.content.toString("utf8").split("\n").length;
  const tokens = roughTokens(split.body);
  if (lines > SKILL_MD_LINES || tokens > BODY_TOKENS)
    warnings.push(
      `SKILL.md 有 ${lines} 行、正文约 ${tokens} token，规范建议不超过 ${SKILL_MD_LINES} 行、${BODY_TOKENS} token：可以把详细内容拆到 references/ 下的文件里，正文里写明什么时候去读`,
    );

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, name: name as string, description: description as string, warnings };
}

// ---- 上传 ----

type Pending = { jobId: string; upload: SkillUpload; bytes: number; at: number };

// 上传上来还没装上的技能，按上传 id 存。一个进程一份：上传的 HTTP 接口和 `install` 的 `call` 都在这个进程里处理。
const uploads = new Map<string, Pending>();

/**
 * 解析 runner 上传的请求体（`SkillBundle`），内容来自网络，不可信。
 * @returns 解码后的文件；格式不对或超过上限时返回 `{ error, status }`，`error` 是给模型看的原因（413 写明超的是哪一项）
 */
export function parseBundle(body: unknown): SkillUpload | { error: string; status: 400 | 413 } {
  if (typeof body !== "object" || body === null)
    return { error: "请求体要是 SkillBundle 的 JSON", status: 400 };
  const { files, folder } = body as Record<string, unknown>;
  if (!Array.isArray(files)) return { error: "files 要是数组", status: 400 };
  if (folder !== undefined && typeof folder !== "string")
    return { error: "folder 要是字符串", status: 400 };
  if (files.length > SKILL_FILES_MAX)
    return { error: `有 ${files.length} 个文件，一条技能最多 ${SKILL_FILES_MAX} 个`, status: 413 };
  const decoded: UploadFile[] = [];
  let total = 0;
  for (const file of files as unknown[]) {
    const f = file as Record<string, unknown>;
    if (
      typeof f !== "object" ||
      f === null ||
      typeof f.path !== "string" ||
      typeof f.data !== "string" ||
      typeof f.executable !== "boolean"
    )
      return { error: "files 里的每一项要有 path、executable、data", status: 400 };
    const content = Buffer.from(f.data, "base64");
    if (content.length > SKILL_FILE_MAX_BYTES)
      return {
        error: `文件「${f.path}」有 ${kb(content.length)}，单个文件最多 ${kb(SKILL_FILE_MAX_BYTES)}`,
        status: 413,
      };
    total += content.length;
    if (total > SKILL_MAX_BYTES)
      return { error: `全部文件合计超过 ${kb(SKILL_MAX_BYTES)}，一条技能最多这么大`, status: 413 };
    decoded.push({ path: f.path, executable: f.executable, content });
  }
  return { files: decoded, ...(folder !== undefined && { folder }) };
}

/**
 * 存下一次上传，等 `install` 来取。过期的和超出总量的旧上传顺带丢掉。
 * @param jobId 上传它的任务；只有这个任务的 `install` 能用它
 * @returns 上传 id
 */
export function saveUpload(jobId: string, upload: SkillUpload, now = Date.now()): string {
  for (const [id, entry] of uploads) if (now - entry.at > UPLOAD_TTL) uploads.delete(id);
  const bytes = upload.files.reduce((sum, file) => sum + file.content.length, 0);
  let held = [...uploads.values()].reduce((sum, entry) => sum + entry.bytes, 0);
  // Map 按插入顺序遍历，先丢最早的。
  for (const [id, entry] of uploads) {
    if (held + bytes <= UPLOADS_MAX_BYTES) break;
    uploads.delete(id);
    held -= entry.bytes;
  }
  const id = randomUUID();
  uploads.set(id, { jobId, upload, bytes, at: now });
  return id;
}

// ---- 查询 ----

type SkillRow = typeof skills.$inferSelect;

const toOwnerArg = (row: { ownerBotId: string | null }): OwnerArg =>
  row.ownerBotId ? "bot" : "team";
const toOwner = (row: { ownerBotId: string | null }): Owner =>
  row.ownerBotId ? { kind: "bot", botId: row.ownerBotId } : { kind: "team" };

// 这个 Bot 能看到的技能行：团队共享的加它自己的。
const usableBy = (botId: string) => or(isNull(skills.ownerBotId), eq(skills.ownerBotId, botId));

// 同名时只留 Bot 自己的（S-3）。`rows` 按名称排好。
function preferOwn<T extends { name: string; ownerBotId: string | null }>(rows: T[]): T[] {
  const byName = new Map<string, T>();
  for (const row of rows) {
    const had = byName.get(row.name);
    if (!had || (row.ownerBotId && !had.ownerBotId)) byName.set(row.name, row);
  }
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * 这个 Bot 能用的全部技能的名称和说明，放进 `job.skills`：团队共享的加它自己的，同名时只留它自己的。按名称排。
 * @param botId 被唤醒的 Bot
 */
export async function jobSkills(db: Db, botId: string): Promise<JobSkill[]> {
  const rows = await db
    .select({ name: skills.name, description: skills.description, ownerBotId: skills.ownerBotId })
    .from(skills)
    .where(usableBy(botId))
    .orderBy(byBytes(skills.name));
  return preferOwn(rows).map((row) => ({
    name: row.name,
    description: row.description,
    owner: toOwnerArg(row),
  }));
}

// 按名称找一条这个 Bot 能碰的技能。`owner` 不写时先找它自己的，再找团队的。
async function findUsable(
  db: Db,
  botId: string,
  name: string,
  owner?: OwnerArg,
): Promise<SkillRow | undefined> {
  const rows = await db
    .select()
    .from(skills)
    .where(and(eq(skills.name, name), usableBy(botId)));
  if (owner === "team") return rows.find((row) => !row.ownerBotId);
  if (owner === "bot") return rows.find((row) => row.ownerBotId === botId);
  return rows.find((row) => row.ownerBotId === botId) ?? rows.find((row) => !row.ownerBotId);
}

/**
 * runner 取用一条技能时给的全部文件（`GET SKILL_PATH/<name>`）。
 * @param owner 不写时按同名时的优先级（先这个 Bot 自己的）
 * @returns 这个 Bot 用不到这条技能时返回 `undefined`（接口回 404）
 */
export async function skillBundle(
  db: Db,
  botId: string,
  name: string,
  owner?: OwnerArg,
): Promise<SkillBundle | undefined> {
  const row = await findUsable(db, botId, name, owner);
  if (!row) return undefined;
  const files = await db
    .select()
    .from(skillFiles)
    .where(eq(skillFiles.skillId, row.id))
    .orderBy(byBytes(skillFiles.path));
  return {
    files: files.map((file) => ({
      path: file.path,
      executable: file.executable,
      data: file.content.toString("base64"),
    })),
  };
}

/**
 * 网页的技能列表（`GET /api/skills`）：先团队共享的，再按 Bot 新建的先后，同一归属内按名称排。
 * 文件是不是文本只看开头几 KB，不把内容全读出来。
 * @param id 只要这一条时给它的 id（详情接口用）
 */
export async function listSkills(db: Db, id?: string): Promise<Skill[]> {
  const rows = await db
    .select({ skill: skills, botCreatedAt: bots.createdAt })
    .from(skills)
    .leftJoin(bots, eq(bots.id, skills.ownerBotId))
    .where(id ? eq(skills.id, id) : undefined)
    .orderBy(
      sql`${skills.ownerBotId} is not null`,
      asc(bots.createdAt),
      asc(skills.ownerBotId),
      byBytes(skills.name),
    );
  if (rows.length === 0) return [];
  const files = await db
    .select({
      skillId: skillFiles.skillId,
      path: skillFiles.path,
      size: skillFiles.size,
      head: sql<Buffer>`substring(${skillFiles.content} from 1 for ${SNIFF_BYTES})`,
    })
    .from(skillFiles)
    .where(
      inArray(
        skillFiles.skillId,
        rows.map((row) => row.skill.id),
      ),
    )
    .orderBy(byBytes(skillFiles.path));
  const bySkill = new Map<string, SkillFile[]>();
  for (const file of files) {
    const list = bySkill.get(file.skillId) ?? [];
    bySkill.set(file.skillId, list);
    list.push({
      path: file.path,
      size: file.size,
      text: isText(file.head, file.size > SNIFF_BYTES),
    });
  }
  return rows.map(({ skill }) => ({
    id: skill.id,
    name: skill.name,
    description: skill.description,
    owner: toOwner(skill),
    files: bySkill.get(skill.id) ?? [],
    size: skill.size,
    updatedAt: skill.updatedAt.getTime(),
    ...(skill.updatedBy && { updatedBy: skill.updatedBy }),
  }));
}

/**
 * 一条技能的详情（`GET /api/skills/:id`）：列表里的内容加上 `SKILL.md` 的 frontmatter 原文和正文。
 * @returns 没有这条技能时返回 `undefined`
 */
export async function skillDetail(db: Db, id: string): Promise<SkillDetail | undefined> {
  const [skill] = await listSkills(db, id);
  if (!skill) return undefined;
  const [md] = await db
    .select({ content: skillFiles.content })
    .from(skillFiles)
    .where(and(eq(skillFiles.skillId, id), eq(skillFiles.path, "SKILL.md")));
  const split = md ? splitSkillMd(md.content.toString("utf8")) : undefined;
  return { ...skill, frontmatter: split?.frontmatter ?? "", body: split?.body ?? "" };
}

/**
 * 技能里一个文件的内容（`GET /api/skills/:id/file`）。文本文件超过 1 MB 的只给前 1 MB。
 * @returns 没有这条技能或这个文件时返回 `undefined`
 */
export async function skillFileContent(
  db: Db,
  id: string,
  path: string,
): Promise<SkillFileContent | undefined> {
  const [file] = await db
    .select({
      size: skillFiles.size,
      head: sql<Buffer>`substring(${skillFiles.content} from 1 for ${PREVIEW_MAX})`,
    })
    .from(skillFiles)
    .where(and(eq(skillFiles.skillId, id), eq(skillFiles.path, path)));
  if (!file) return undefined;
  const truncated = file.size > PREVIEW_MAX;
  if (!isText(file.head, truncated)) return { path, size: file.size };
  // 截断处可能切在一个字符中间，`toString` 会把那半个字符换成 U+FFFD，只影响最后一个字。
  return {
    path,
    size: file.size,
    text: file.head.toString("utf8"),
    ...(truncated && { truncated: true }),
  };
}

// ---- skill 工具的处理函数 ----

// 归属从 Bot 的角度（`OwnerArg`）换成接口里的写法。
const ownerOf = (owner: OwnerArg, botId: string): Owner =>
  owner === "team" ? { kind: "team" } : { kind: "bot", botId };

// 找不到要操作的那条技能时给模型的原因。
const missing = (name: string, owner?: OwnerArg) =>
  owner
    ? `没有${ownerText(owner)}技能 ${name}。用 list 看看你能用哪些`
    : `没有叫 ${name} 的技能（只能操作团队共享的和你自己的）。用 list 看看你能用哪些`;

/** 技能的处理函数，建一次，交给 `calls.ts` 的表。 */
export type Skills = ReturnType<typeof createSkills>;

/**
 * 建 `skill` 工具的处理函数。
 * @param deps `events` 用来在技能变了之后通知网页（`changed: skills`）
 */
export function createSkills({ db, events }: { db: Db; events: Events }) {
  const changed = () => events.publish({ type: "changed", resource: "skills" });

  async function install(
    source: CallSource,
    uploadId: string,
    owner: OwnerArg,
  ): Promise<CallReply> {
    const pending = uploads.get(uploadId);
    if (!pending || pending.jobId !== source.jobId)
      throw new Error(
        "找不到这次上传：上传的内容只在上传它的那次任务里有效，可能已经过期。重新调用 install",
      );
    const checked = checkSkill(pending.upload);
    if (!checked.ok)
      throw new Error(
        `这条技能不符合 Agent Skills 的规则，没有安装。要改的地方：\n${checked.problems.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n改好后再 install 一次。`,
      );
    uploads.delete(uploadId);
    const { name, description, warnings } = checked;
    const ownerBotId = owner === "team" ? null : source.botId;
    const size = pending.upload.files.reduce((sum, file) => sum + file.content.length, 0);
    const now = new Date();
    const save = () =>
      db.transaction(async (tx) => {
        const ownerIs = ownerBotId ? eq(skills.ownerBotId, ownerBotId) : isNull(skills.ownerBotId);
        // 先锁住同名同归属的那一行（有的话），两个任务同时装同一个名字时一个接一个来。
        const [existing] = await tx
          .select({ id: skills.id })
          .from(skills)
          .where(and(eq(skills.name, name), ownerIs))
          .for("update");
        let id = existing?.id;
        if (id) {
          await tx
            .update(skills)
            .set({ description, size, updatedBy: source.botId, updatedAt: now })
            .where(eq(skills.id, id));
          await tx.delete(skillFiles).where(eq(skillFiles.skillId, id));
        } else {
          id = randomUUID();
          await tx.insert(skills).values({
            id,
            ownerBotId,
            name,
            description,
            size,
            updatedBy: source.botId,
            updatedAt: now,
          });
        }
        const skillId = id;
        await tx.insert(skillFiles).values(
          pending.upload.files.map((file) => ({
            skillId,
            path: file.path,
            size: file.content.length,
            executable: file.executable,
            content: file.content,
          })),
        );
        return Boolean(existing);
      });
    let replaced: boolean;
    try {
      replaced = await save();
    } catch (error) {
      // 两个任务同时新装同一个名字：后插入的违反唯一约束、整个事务回滚，这时那一行已经有了，再来一次就是覆盖。
      if (pgErrorCode(error) !== "23505") throw error;
      replaced = await save();
    }
    changed();
    const lines = [
      `${replaced ? "已覆盖" : "已安装"}技能 ${name}（${ownerText(owner)}），${pending.upload.files.length} 个文件，共 ${kb(size)}。`,
    ];
    const other = await findUsable(db, source.botId, name, owner === "team" ? "bot" : "team");
    if (other && owner === "team")
      lines.push(
        `注意：你自己也有一条叫 ${name} 的技能，对你来说它优先，你用不到刚装的这条团队共享的；别的 Bot 用的是团队共享的这条。`,
      );
    if (other && owner === "bot")
      lines.push(
        `团队里也有一条叫 ${name} 的共享技能；对你来说你自己的这条优先，别的 Bot 仍然用团队共享的那条。`,
      );
    if (warnings.length > 0)
      lines.push(`提醒（不影响使用）：\n${warnings.map((w) => `- ${w}`).join("\n")}`);
    lines.push(`要用它时调用 skill 的 use。`);
    return {
      content: lines.join("\n"),
      skill: { action: replaced ? "update" : "install", name, owner: ownerOf(owner, source.botId) },
    };
  }

  async function list(source: CallSource): Promise<string> {
    const rows = await db
      .select({
        name: skills.name,
        description: skills.description,
        ownerBotId: skills.ownerBotId,
        size: skills.size,
      })
      .from(skills)
      .where(usableBy(source.botId))
      .orderBy(byBytes(skills.name));
    if (rows.length === 0) return "还没有你能用的技能。";
    const usable = preferOwn(rows);
    const hidden = rows.filter((row) => !usable.includes(row));
    const lines = usable.map(
      (row) =>
        `- ${row.name}（${ownerText(toOwnerArg(row))}，${kb(row.size)}）：${row.description}`,
    );
    if (hidden.length > 0)
      lines.push(
        `\n团队共享的 ${hidden.map((row) => row.name).join("、")} 和你自己的同名，对你来说你自己的优先；要操作团队的那条时写 owner: team。`,
      );
    return `你能用的技能（${usable.length} 条）：\n${lines.join("\n")}`;
  }

  async function remove(source: CallSource, name: string, owner?: OwnerArg): Promise<CallReply> {
    const row = await findUsable(db, source.botId, name, owner);
    if (!row) throw new Error(missing(name, owner));
    await db.delete(skills).where(eq(skills.id, row.id));
    changed();
    const was = toOwnerArg(row);
    return {
      content: `已删除技能 ${name}（${ownerText(was)}）。`,
      skill: { action: "remove", name, owner: toOwner(row) },
    };
  }

  async function move(
    source: CallSource,
    name: string,
    owner: OwnerArg | undefined,
    to: OwnerArg,
  ): Promise<CallReply> {
    const row = await findUsable(db, source.botId, name, owner);
    if (!row) throw new Error(missing(name, owner));
    const from = toOwnerArg(row);
    if (from === to) throw new Error(`技能 ${name} 已经是${ownerText(to)}，不用改`);
    const clash = await findUsable(db, source.botId, name, to);
    if (clash)
      throw new Error(
        `${ownerText(to)}技能里已经有一条叫 ${name} 的，不能改过去。先删掉或改名其中一条`,
      );
    try {
      await db
        .update(skills)
        .set({
          ownerBotId: to === "team" ? null : source.botId,
          updatedBy: source.botId,
          updatedAt: new Date(),
        })
        .where(eq(skills.id, row.id));
    } catch (error) {
      // 唯一约束：查过之后、改之前刚好有别的任务装了同名的。
      if (pgErrorCode(error) === "23505")
        throw new Error(`${ownerText(to)}技能里刚刚有了一条叫 ${name} 的，不能改过去`, {
          cause: error,
        });
      throw error;
    }
    changed();
    return {
      content: `已把技能 ${name} 从${ownerText(from)}改成${ownerText(to)}。${to === "team" ? "现在所有 Bot 都能用它。" : "现在只有你能用它。"}`,
      skill: { action: "move", name, owner: ownerOf(to, source.botId) },
    };
  }

  return {
    /**
     * 处理一次 `skill` 调用。
     * @returns 给模型看的内容；改动了技能（装上、覆盖、改归属、删除）时带上 `skill`
     * @throws 不合规、找不到、上传已过期、新归属下已经有同名的时抛错，`message` 是给模型看的原因
     */
    async handle(source: CallSource, args: SkillArgs): Promise<string | CallReply> {
      if (args.action === "install") return install(source, args.uploadId, args.owner ?? "bot");
      if (args.action === "list") return list(source);
      if (args.action === "remove") return remove(source, args.name.trim(), args.owner);
      return move(source, args.name.trim(), args.owner, args.to);
    },
  };
}
