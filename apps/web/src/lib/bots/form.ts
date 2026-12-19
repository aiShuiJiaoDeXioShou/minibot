/** Bot 表单（新建、设置）里不涉及界面的部分：名称有没有被占用、保存时该发哪些字段。 */
import type { Thinking } from "@minibot/protocol";
import type { Bot, UpdateBotBody } from "@minibot/protocol/api";

/** 名称最多几个字符，和 server 一样按 JavaScript 字符串的长度算（PRD N-3）。 */
const NAME_MAX = 40;

/**
 * 名称哪里不合规矩（PRD N-3）：空、超过 40 个字符、有 `@` 或换行等控制字符、和别的 Bot 重名。
 * 提示文字和 server 返回的一致，最终仍以 server 为准。
 * @param taken 别的 Bot 已经用掉的名称
 * @returns 合规矩时返回 `undefined`，否则是可以直接显示的一句话
 */
export function nameProblem(taken: Iterable<string>, name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) return "名称不能为空";
  if (trimmed.length > NAME_MAX) return `名称不能超过 ${NAME_MAX} 个字符`;
  if (/[@\p{Cc}]/u.test(trimmed)) return "名称要写在一行里，不能有 @";
  if (nameTaken(taken, trimmed)) return "这个名称已经被别的 Bot 用了";
  return undefined;
}

/**
 * `name` 是不是已经被用了。和 server 一样不区分大小写，不算首尾的空白。
 * 最终以 server 为准（重名时 409），这里只是让人在提交之前就看到。
 */
export function nameTaken(taken: Iterable<string>, name: string): boolean {
  const wanted = name.trim().toLowerCase();
  for (const other of taken) if (other.trim().toLowerCase() === wanted) return true;
  return false;
}

/**
 * 「设置」表单保存时发给 server 的内容：只带改了的字段。
 * @param draft 表单里现在的值；`model` 为 `undefined` 表示用默认模型，发出去是 `null`
 */
export function botPatch(
  bot: Bot,
  draft: { name: string; prompt: string; model: string | undefined; thinking: Thinking },
): UpdateBotBody {
  const patch: UpdateBotBody = {};
  if (draft.name !== bot.name) patch.name = draft.name;
  if (draft.prompt !== bot.prompt) patch.prompt = draft.prompt;
  if (draft.model !== bot.model) patch.model = draft.model ?? null;
  if (draft.thinking !== bot.thinking) patch.thinking = draft.thinking;
  return patch;
}
