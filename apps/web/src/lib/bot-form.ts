/** Bot 表单（新建、设置）里不涉及界面的部分：名称有没有被占用、保存时该发哪些字段。 */
import type { Bot, UpdateBotBody } from "@minibot/protocol/api";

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
  draft: { name: string; prompt: string; model: string | undefined },
): UpdateBotBody {
  const patch: UpdateBotBody = {};
  if (draft.name !== bot.name) patch.name = draft.name;
  if (draft.prompt !== bot.prompt) patch.prompt = draft.prompt;
  if (draft.model !== bot.model) patch.model = draft.model ?? null;
  return patch;
}
