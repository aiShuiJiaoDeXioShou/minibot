/**
 * 看板「记忆」（D6）：团队记忆全文（渲染成 Markdown，显示大小和最后是哪个 Bot 在什么时候改的），下面是每个 Bot 自己的记忆
 * （默认收起，点一行展开）。全部只读：团队记忆由 Bot 用 `team_memory` 工具改，Bot 记忆由它自己在任务里改。
 * 改团队记忆的 Bot 被删了时只写时间。
 */
import type { Bot, TeamMemory } from "@minibot/protocol/api";
import { useState } from "react";
import { BotAvatar } from "@/components/bot-avatar.tsx";
import { Icon } from "@/components/icon.tsx";
import { Markdown } from "@/components/markdown.tsx";
import { Card, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { formatBytes, formatTime } from "@/lib/format.ts";
import { zh } from "@/lib/spacing.ts";

const utf8 = new TextEncoder();

// 团队记忆右上角的那一行：「3.2 KB · db-01 改于 10:06」；改它的 Bot 不在了时「3.2 KB · 改于 10:06」；
// 从没改过时只有大小，还是空的时什么都不写。
function teamSource(memory: TeamMemory, bots: readonly Bot[], now: number): string {
  const size = formatBytes(memory.size);
  if (memory.updatedAt === undefined) return memory.size > 0 ? size : "";
  const by = bots.find((b) => b.id === memory.updatedBy)?.name;
  const at = formatTime(memory.updatedAt, now);
  return by ? zh`${size} · ${by} 改于 ${at}` : `${size} · 改于 ${at}`;
}

function botSource(bot: Bot, now: number): string {
  if (!bot.memory.trim()) return "还没有记下任何东西";
  const size = formatBytes(utf8.encode(bot.memory).length);
  return bot.memoryUpdatedAt === undefined
    ? size
    : `${size} · 更新于 ${formatTime(bot.memoryUpdatedAt, now)}`;
}

function BotMemoryRow({ bot, now }: { bot: Bot; now: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b last:border-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-12 w-full cursor-pointer items-center gap-2 px-3 text-left hover:bg-accent"
      >
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          className="shrink-0 text-muted-foreground"
        />
        <BotAvatar id={bot.id} size={20} />
        <span className="min-w-0 truncate text-label-lg">{bot.name}</span>
        <span className="ml-auto shrink-0 text-label-sm text-muted-foreground">
          {botSource(bot, now)}
        </span>
      </button>
      {open && (
        <div className="px-4 pt-1 pb-4">
          {bot.memory.trim() ? (
            <Markdown text={bot.memory} />
          ) : (
            <p className="text-body-sm text-muted-foreground">它还没有记下任何东西。</p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 「记忆」标签的内容。
 * @param props.memory 团队记忆
 * @param props.bots 全部 Bot，带各自的记忆；也用来查出改团队记忆的那个 Bot 的名称
 * @param props.now 显示时间用的当前时刻
 */
export function BoardMemoryView({
  memory,
  bots,
  now,
}: {
  memory: TeamMemory;
  bots: readonly Bot[];
  now: number;
}) {
  return (
    <>
      <section className="flex flex-col gap-2">
        <Card className="gap-3">
          <CardHeader className="flex-wrap">
            <CardTitle className="flex items-center gap-2">
              <Icon name="memory" />
              团队记忆
            </CardTitle>
            <span className="ml-auto text-label-sm text-muted-foreground">
              {teamSource(memory, bots, now)}
            </span>
          </CardHeader>
          {memory.text.trim() ? (
            <Markdown text={memory.text} />
          ) : (
            <p className="text-body-sm text-muted-foreground">
              团队记忆还是空的。在对话里告诉任何一个 Bot「以后所有 Bot 都要……」，它会记进来。
            </p>
          )}
        </Card>
        <p className="text-label-sm text-muted-foreground">
          所有 Bot 每次任务都会读到。由 Bot 维护，要改，到对话里告诉任何一个 Bot。
        </p>
      </section>
      {bots.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-label-md text-muted-foreground">各个 Bot 的记忆</h2>
          <Card className="gap-0 p-0">
            {bots.map((bot) => (
              <BotMemoryRow key={bot.id} bot={bot} now={now} />
            ))}
          </Card>
        </section>
      )}
    </>
  );
}
