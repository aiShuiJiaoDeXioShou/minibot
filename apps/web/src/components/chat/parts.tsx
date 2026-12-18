/**
 * 对话里的小零件：气泡、居中的事件行、工具调用、任务的状态行（DESIGN.md「Components」里对话相关的几条）。
 * 怎么把一串消息排成这些零件，见同目录的 `conversation.tsx`。
 */
import { type ReactNode, useState } from "react";
import { BotAvatar } from "@/components/bot-avatar.tsx";
import { Icon, type IconName } from "@/components/icon.tsx";
import { RUN_STATUS_TEXT, WorkingDots } from "@/components/status.tsx";
import { Button } from "@/components/ui/button.tsx";
import { formatDuration } from "@/lib/format.ts";
import { toolArgs } from "@/lib/connections.ts";
import type { Part, Run } from "@minibot/protocol/api";
import { useAction } from "@/lib/use-action.ts";
import { useNow } from "@/lib/use-now.ts";
import { cn } from "@/lib/utils.ts";

/**
 * 气泡。`self` 是当前成员自己说的话：墨色、靠右；否则是灰色、靠左。
 * 代码块和表格放进气泡时用 `wide`，可以撑满整行。
 */
export function Bubble({
  self = false,
  wide = false,
  muted = false,
  children,
}: {
  self?: boolean;
  wide?: boolean;
  muted?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-2xl px-4 py-2 text-body-md break-words",
        self ? "max-w-[76%] self-end bg-primary text-primary-foreground" : "bg-muted",
        !self && (wide ? "w-full" : "max-w-[86%]"),
        muted && "text-muted-foreground",
      )}
    >
      {children}
    </div>
  );
}

/** 居中的一行小字：时间分隔、例行任务触发、Bot 建好了例行任务、改动了技能或连接。 */
export function EventLine({ icon, children }: { icon?: IconName; children: ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-1.5 self-stretch py-1 text-center text-label-sm text-muted-foreground">
      {icon && <Icon name={icon} />}
      <span>{children}</span>
    </div>
  );
}

const TOOL_ICONS: Partial<Record<string, IconName>> = {
  bash: "terminal",
  routine: "clock",
  skill: "skill",
  mcp: "plug",
  team_memory: "memory",
};

function toolIcon(tool: string): IconName {
  return TOOL_ICONS[tool] ?? (tool.startsWith("mcp__") ? "plug" : "file");
}

/**
 * 一次工具调用。收起时是一行灰色等宽小字，点了展开成带描边的块，显示完整输出。
 * `routine` 工具成功保存时不用这个，显示成事件行（见 `conversation.tsx`）。
 */
export function ToolCall({ part }: { part: Extract<Part, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
  // 连接工具写明是哪条连接的哪个工具，后面跟参数的开头，展开后上面是完整的参数（D5）；别的工具是工具名加 `target`。
  const args = part.mcp ? toolArgs(part.target) : undefined;
  const label = part.mcp
    ? `${part.mcp.connection} · ${part.mcp.tool} ${args!.short}`.trim()
    : part.tool === "bash"
      ? part.target
      : `${part.tool} ${part.target}`.trim();
  const row = (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center gap-2 text-left font-mono text-mono-md",
        open
          ? "px-3.5 py-2 text-foreground"
          : "px-4 py-0.5 text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon name={toolIcon(part.tool)} className="shrink-0" />
      <span className="min-w-0 truncate">{label}</span>
      {part.state === "error" && (
        <span className="shrink-0 font-sans text-label-sm text-destructive">失败</span>
      )}
      {part.state === "running" ? (
        <WorkingDots className="shrink-0" />
      ) : (
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          className="shrink-0 text-faint-foreground"
        />
      )}
    </button>
  );
  if (!open) return row;
  return (
    <div className="w-[86%] overflow-hidden rounded-lg border bg-card">
      {row}
      {args?.full && (
        <pre className="max-h-80 overflow-auto border-t px-3.5 py-2.5 font-mono text-mono-sm">
          {args.full}
        </pre>
      )}
      <pre className="max-h-80 overflow-auto border-t bg-muted px-3.5 py-2.5 font-mono text-mono-sm">
        {part.output || (part.state === "running" ? "还没有输出" : "没有输出")}
        {part.truncated && "\n\n输出超过 4 KB，已截断。完整内容在这台机器的工作日志里。"}
      </pre>
    </div>
  );
}

/**
 * 一次任务的最后一行。执行中时是动着的小头像、计时和「停止」；结束后换成「完成 · 48 秒」这样一行。
 * 「停止」返回 Promise 时，等待期间按钮不可点，没停下来的原因写在旁边；停下来后的状态从 `/ws` 来。
 */
export function RunLine({
  botId,
  run,
  onStop,
}: {
  botId: string;
  run: Run;
  onStop?: () => Promise<unknown> | void;
}) {
  // 失联的任务还没有结束时间，耗时接着走。
  const now = useNow(run.status === "running" || run.status === "lost");
  const stop = useAction(() => onStop?.());
  const took = formatDuration((run.endedAt ?? now) - run.startedAt);
  if (run.status === "running")
    return (
      <div className="flex flex-wrap items-center gap-2 px-1 text-label-md text-muted-foreground">
        <BotAvatar id={botId} size={22} mood="working" />
        <span>执行中 · {took}</span>
        {onStop && (
          <Button
            variant="outline"
            size="sm"
            disabled={stop.pending}
            onClick={() => void stop.run()}
          >
            停止
          </Button>
        )}
        {stop.error && (
          <span className="text-label-sm text-destructive">没停下来：{stop.error}</span>
        )}
      </div>
    );
  const mood = run.status === "succeeded" ? "happy" : run.status === "failed" ? "sad" : "idle";
  return (
    <div
      className={cn(
        "flex items-center gap-2 px-1 text-label-sm",
        run.status === "failed"
          ? "text-destructive"
          : run.status === "lost"
            ? "text-attention"
            : "text-muted-foreground",
      )}
    >
      <BotAvatar id={botId} size={20} mood={mood} />
      <span>
        {RUN_STATUS_TEXT[run.status]} · {took}
        {run.status === "lost" && "（机器断线，重连后以机器上报的为准）"}
      </span>
    </div>
  );
}
