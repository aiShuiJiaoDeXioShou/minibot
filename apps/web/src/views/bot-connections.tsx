/**
 * Bot 设置里「自己的连接」一节（D5）：列出这个 Bot 自己的连接（名称、类型、状态、工具数），链接到看板的「连接」。
 * 只读，不能填凭证、不能增删改。
 */
import type { Bot } from "@minibot/protocol/api";
import { Card, CardHeader, CardTitle } from "@/components/ui/card.tsx";

/**
 * 「自己的连接」一节。
 * @param props.bot 这个 Bot
 */
export function BotConnectionsSection({ bot: _bot }: { bot: Bot }) {
  // shortcut: D5 接上这个 Bot 自己的连接列表（从 `lib/queries/connections.ts` 取）和去看板的链接。
  return (
    <Card>
      <CardHeader>
        <CardTitle>自己的连接</CardTitle>
      </CardHeader>
      <p className="text-body-sm text-muted-foreground">还没有内容。</p>
    </Card>
  );
}
