/**
 * 群聊菜单（`chat-menu.tsx`）里删除确认弹窗的那段说明：会删掉多少条消息、哪几条例行任务（PRD C-1）。数据来自 `GET /api/chats/:id/impact`。
 */
import type { ChatImpact } from "@minibot/protocol/api";
import { zh } from "#lib/text/spacing.ts";

/**
 * 写成两句话：第一句是消息，第二句是例行任务（没有就不写）。例行任务写成「Bot 名的「名称」」，用顿号隔开。
 * @param botName 按 Bot id 找名称；找不到时（Bot 刚被删）给 `undefined`，写成「已删除的 Bot」
 */
export function chatDeletionText(
  impact: ChatImpact,
  botName: (botId: string) => string | undefined,
): string {
  const messages =
    impact.messages === 0
      ? "这个群聊里还没有消息。"
      : `里面的 ${impact.messages} 条消息会全部删除，不能恢复。`;
  if (impact.routines.length === 0) return messages;
  const names = impact.routines
    .map((r) => zh`${botName(r.botId) ?? "已删除的 Bot"}的「${r.name}」`)
    .join("、");
  return `${messages}把结果发到这里的 ${impact.routines.length} 条例行任务也会一起删除：${names}。`;
}
