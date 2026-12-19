/**
 * 把技能的行转成 protocol 的类型：网页的 `Skill`、`SkillDetail`、`SkillFileContent`，runner 取用时的 `SkillBundle`，
 * 任务下发时的 `JobSkill`，以及归属的两种写法（网页的 `Owner`、模型的 `OwnerArg`）。`Date` 转毫秒只在这里做。
 */
import type { JobSkill, OwnerArg, SkillBundle } from "@minibot/protocol";
import type { Owner, Skill, SkillDetail, SkillFile, SkillFileContent } from "@minibot/protocol/api";
import { isText, splitSkillMd } from "./rules.ts";
import type { SkillFileHead, SkillFileRow, SkillRow } from "./skills.repository.ts";

/** 归属在接口里的写法：`ownerBotId` 为空是团队共享的。 */
export const presentOwner = (ownerBotId: string | null): Owner =>
  ownerBotId ? { kind: "bot", botId: ownerBotId } : { kind: "team" };

/** 归属从 Bot 的角度说（工具的参数、任务里的技能清单）：`ownerBotId` 为空是 `team`，否则是 `bot`。 */
export const presentOwnerArg = (ownerBotId: string | null): OwnerArg =>
  ownerBotId ? "bot" : "team";

/**
 * 列表里的一个文件。是不是文本只看开头。
 * @param sniffed `file.head` 最多读了几个字节：文件比它大时，开头末尾被切开的半个字符不算错
 */
export function presentSkillFile(file: SkillFileHead, sniffed: number): SkillFile {
  return { path: file.path, size: file.size, text: isText(file.head, file.size > sniffed) };
}

/** 网页列表里的一条技能。`files` 已经按路径排好。 */
export function presentSkill(row: SkillRow, files: SkillFile[]): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    owner: presentOwner(row.ownerBotId),
    files,
    size: row.size,
    updatedAt: row.updatedAt.getTime(),
    ...(row.updatedBy && { updatedBy: row.updatedBy }),
  };
}

/**
 * 一条技能的详情：列表里的内容加上 `SKILL.md` 的 frontmatter 原文和正文。
 * @param skillMd `SKILL.md` 的内容；没有这个文件或拆不出 frontmatter 时两项都是空字符串
 */
export function presentSkillDetail(skill: Skill, skillMd: Buffer | undefined): SkillDetail {
  const split = skillMd ? splitSkillMd(skillMd.toString("utf8")) : undefined;
  return { ...skill, frontmatter: split?.frontmatter ?? "", body: split?.body ?? "" };
}

/**
 * 网页上看一个文件的内容：文本文件带 `text`，比 `max` 大的只带前 `max` 个字节并标上 `truncated`；不是文本的只有大小。
 * @param max `file.head` 最多读了几个字节
 */
export function presentSkillFileContent(file: SkillFileHead, max: number): SkillFileContent {
  const truncated = file.size > max;
  if (!isText(file.head, truncated)) return { path: file.path, size: file.size };
  // 截断处可能切在一个字符中间，`toString` 会把那半个字符换成 U+FFFD，只影响最后一个字。
  return {
    path: file.path,
    size: file.size,
    text: file.head.toString("utf8"),
    ...(truncated && { truncated: true }),
  };
}

/** runner 取用一条技能时给的全部文件，内容用 base64 编码。 */
export function presentBundle(files: SkillFileRow[]): SkillBundle {
  return {
    files: files.map((file) => ({
      path: file.path,
      executable: file.executable,
      data: file.content.toString("base64"),
    })),
  };
}

/** 任务下发时 `job.skills` 里的一条：名称、说明和从 Bot 的角度说的归属。 */
export function presentJobSkill(
  row: Pick<SkillRow, "name" | "description" | "ownerBotId">,
): JobSkill {
  return { name: row.name, description: row.description, owner: presentOwnerArg(row.ownerBotId) };
}
