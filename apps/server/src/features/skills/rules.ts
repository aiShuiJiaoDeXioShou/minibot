/**
 * 技能（D4）的规则，都是纯函数：按 Agent Skills 的规则（PRD S-1、S-2）检查一个技能文件夹，拆 `SKILL.md` 的 frontmatter，
 * 判断文件是不是文本，以及解码 runner 上传的请求体。不碰数据库，service、presenter、routes 和 tool 都用。
 *
 * 几个不明显的选择：
 * - 规则在 `checkSkill` 里一次查完，违反几条就列几条，Bot 一次就能改对。Claude 的两条额外限制
 *   （`name` 不含 `anthropic`、`claude`，`name` 和 `description` 里没有 `<`、`>`）和「`SKILL.md` 太长」只提醒、不拒绝。
 * - frontmatter 用 `yaml` 包解析（多行、折叠、引号、映射都按 YAML 的规矩），只读约定的几个字段；
 *   约定以外的字段不解释，原文留在 `SKILL.md` 里，网页详情里显示的也是原文。`metadata` 的值不是字符串时只提醒：
 *   规范写的是字符串到字符串的映射，但现成的技能里常见 `version: 1.0` 这种写法，拒绝了就不能「原样装进来」。
 * - 上传的请求体先按 `@minibot/protocol` 的 `skillBundleSchema` 校验写法（400），再解码 base64 查文件数和大小的上限（413）。
 */
import {
  type OwnerArg,
  SKILL_FILE_MAX_BYTES,
  SKILL_FILES_MAX,
  SKILL_MAX_BYTES,
  skillBundleSchema,
} from "@minibot/protocol";
import { parseDocument } from "yaml";
import { AppError } from "#core/errors.ts";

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

/** 归属在给模型看的文字里怎么说：「团队共享的」或「你自己的」。 */
export const ownerText = (owner: OwnerArg) => (owner === "team" ? "团队共享的" : "你自己的");

/** 字节数在给模型看的文字里怎么写：`512 B`、`3.2 KB`、`5.0 MB`。 */
export const kb = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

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

/**
 * 能按 UTF-8 解码、没有 0 字节的才算文本。
 * @param partial 为真时 `bytes` 只是文件开头，末尾被切开的半个字符不算错
 */
export function isText(bytes: Uint8Array, partial = false): boolean {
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

/**
 * 解析 runner 上传的请求体（`SkillBundle`），内容来自网络，不可信：先按 `skillBundleSchema` 校验写法，再解码 base64，
 * 按约定的上限查文件数、单个文件和合计的大小。路径合不合规、有没有 `SKILL.md` 不在这里查，安装时由 `checkSkill` 查。
 * @returns 解码后的文件
 * @throws 写法不对时抛 `AppError("invalid", …)`；超过上限时抛 `AppError("too-large", …)`，写明超的是哪一项。原因是给模型看的
 */
export function parseBundle(body: unknown): SkillUpload {
  const parsed = skillBundleSchema.safeParse(body);
  // 校验失败时 zod 至少给一条问题，后面的默认原因只是让类型完整。
  if (!parsed.success)
    throw new AppError(
      "invalid",
      parsed.error.issues[0]?.message ?? "请求体要是 SkillBundle 的 JSON",
    );
  const { files, folder } = parsed.data;
  if (files.length > SKILL_FILES_MAX)
    throw new AppError(
      "too-large",
      `有 ${files.length} 个文件，一条技能最多 ${SKILL_FILES_MAX} 个`,
    );
  const decoded: UploadFile[] = [];
  let total = 0;
  for (const file of files) {
    const content = Buffer.from(file.data, "base64");
    if (content.length > SKILL_FILE_MAX_BYTES)
      throw new AppError(
        "too-large",
        `文件「${file.path}」有 ${kb(content.length)}，单个文件最多 ${kb(SKILL_FILE_MAX_BYTES)}`,
      );
    total += content.length;
    if (total > SKILL_MAX_BYTES)
      throw new AppError(
        "too-large",
        `全部文件合计超过 ${kb(SKILL_MAX_BYTES)}，一条技能最多这么大`,
      );
    decoded.push({ path: file.path, executable: file.executable, content });
  }
  return { files: decoded, ...(folder !== undefined && { folder }) };
}
