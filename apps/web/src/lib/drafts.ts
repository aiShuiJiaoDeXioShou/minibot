/**
 * 对话输入框里的草稿：还没发出去的文字，按对话 id 存在网页内存里。
 * 切换 Bot、切换标签或打开别的页面时输入框会卸载，回来时从这里恢复；刷新页面后清空。
 */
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
