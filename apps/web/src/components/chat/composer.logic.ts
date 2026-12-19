/**
 * 输入框（`composer.tsx`）用的逻辑：@提及——找出光标前正在输入的 `@名称`，以及选中候选后怎么替换；
 * 草稿——还没发出去的文字，按对话 id 存在网页内存里。切换 Bot、切换标签或打开别的页面时输入框会卸载，
 * 回来时从这里恢复；刷新页面后清空。
 */

/** 光标前正在输入的提及。`start` 是 `@` 的位置，`query` 是 `@` 和光标之间的文字。 */
export type ActiveMention = { start: number; query: string };

/**
 * 找出光标前正在输入的提及：`@` 在开头或空白之后，且 `@` 到光标之间没有空白。
 * @returns 不在输入提及时返回 undefined
 */
export function activeMention(value: string, caret: number): ActiveMention | undefined {
  const before = value.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]!))) return undefined;
  const query = before.slice(at + 1);
  return /\s/.test(query) ? undefined : { start: at, query };
}

/**
 * 用选中的名称替换正在输入的提及，后面补一个空格。
 * @returns 替换后的文字和新的光标位置
 */
export function applyMention(value: string, caret: number, mention: ActiveMention, name: string) {
  const insert = `@${name} `;
  return {
    value: value.slice(0, mention.start) + insert + value.slice(caret),
    caret: mention.start + insert.length,
  };
}

const drafts = new Map<string, string>();

/** 一个对话的草稿，没有时是空字符串。 */
export function getDraft(chatId: string): string {
  return drafts.get(chatId) ?? "";
}

/** 记下一个对话的草稿；空字符串表示清掉，发送成功后调用。 */
export function setDraft(chatId: string, text: string): void {
  if (text) drafts.set(chatId, text);
  else drafts.delete(chatId);
}
