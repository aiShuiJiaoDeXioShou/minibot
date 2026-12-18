/**
 * Bot 设置里「自己的技能」一节（D4）：列出这个 Bot 自己的技能（名称和说明），链接到看板的「技能」。只读，没有新建、导入、删除。
 */
import type { Bot } from "@minibot/protocol/api";
import { Card, CardHeader, CardTitle } from "@/components/ui/card.tsx";

/**
 * 「自己的技能」一节。
 * @param props.bot 这个 Bot
 */
export function BotSkillsSection({ bot: _bot }: { bot: Bot }) {
  // shortcut: D4 接上这个 Bot 自己的技能列表（从 `lib/queries/skills.ts` 取）和去看板的链接。
  return (
    <Card>
      <CardHeader>
        <CardTitle>自己的技能</CardTitle>
      </CardHeader>
      <p className="text-body-sm text-muted-foreground">还没有内容。</p>
    </Card>
  );
}
