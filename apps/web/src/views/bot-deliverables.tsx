/**
 * Bot 页的「成果」标签（D2）：这个 Bot 交付过的全部文件，按「今天 / 本周 / 更早」分组，可以下载、预览、删除，能跳回它所在的那条消息。
 */
import type { Bot } from "@minibot/protocol/api";

/**
 * 「成果」标签的内容。
 * @param props.bot 这个 Bot
 */
export function BotDeliverablesView({ bot: _bot }: { bot: Bot }) {
  // shortcut: D2 接上这个 Bot 的成果列表（从 `lib/queries/deliverables.ts` 取，数据在 `pages/bot.tsx` 里取好再传进来）。
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-content px-4 py-6 md:px-6">
        <p className="text-body-sm text-muted-foreground">还没有内容。</p>
      </div>
    </div>
  );
}
