/**
 * 看板「记忆」（D6）：团队记忆全文（渲染成 Markdown，显示大小和最后是哪个 Bot 在什么时候改的），下面是每个 Bot 自己的记忆（可以展开）。
 * 只读：团队记忆由 Bot 用 `team_memory` 工具改。
 */
import type { TeamMemory } from "@minibot/protocol/api";
import { Markdown } from "@/components/markdown.tsx";
import { Card, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { formatBytes } from "@/lib/format.ts";

/**
 * 「记忆」标签的内容。
 * @param props.memory 团队记忆
 */
export function BoardMemoryView({ memory }: { memory: TeamMemory }) {
  // shortcut: D6 加上最后是哪个 Bot 在什么时候改的、每个 Bot 自己的记忆。
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle>团队记忆</CardTitle>
        <span className="ml-auto text-label-sm text-muted-foreground">
          {formatBytes(memory.size)}，所有 Bot 每次任务都会读到
        </span>
      </CardHeader>
      {memory.text.trim() ? (
        <Markdown text={memory.text} />
      ) : (
        <p className="text-body-sm text-muted-foreground">
          还没有内容。在对话里告诉 Bot「以后所有 Bot 都要……」，它会记进来。
        </p>
      )}
    </Card>
  );
}
