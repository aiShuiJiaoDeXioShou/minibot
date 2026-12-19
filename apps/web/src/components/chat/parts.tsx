/**
 * 对话里的小零件：气泡、居中的事件行、任务的状态行（DESIGN.md「Components」里对话相关的几条）。
 * 工具调用在同目录的 `work-log.tsx`；怎么把一串消息排成这些零件，见 `conversation.tsx`。
 */
import type { ReactNode } from "react";
import { BotAvatar } from "#components/graphics/bot-avatar.tsx";
import { Icon, type IconName } from "#components/graphics/icon.tsx";
import { RUN_STATUS_TEXT } from "#components/status.tsx";
import { Button } from "#components/ui/button.tsx";
import { formatDuration } from "#lib/text/format.ts";
import type { Run } from "@minibot/protocol/api";
import { useAction } from "#lib/use-action.ts";
import { useNow } from "#lib/use-now.ts";
import { cn } from "#lib/utils.ts";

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
export function EventLine({
  icon,
  children,
}: {
  icon?: IconName | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-center gap-1.5 self-stretch py-1 text-center text-label-sm text-muted-foreground">
      {icon && <Icon name={icon} />}
      <span>{children}</span>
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
