/**
 * Bot 页顶栏（PRD P-2）：头像、名字、在哪台机器上，右边是「对话 / 例行任务 / 成果 / 设置」的分段控件。
 * 四个标签是四个地址，用 NavLink 而不是 Tabs：可以收藏、可以用浏览器的后退。
 */
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { BotAvatar } from "@/components/bot-avatar.tsx";
import type { Bot, Machine } from "@minibot/protocol/api";
import { botLook } from "@/lib/bot-machine.ts";
import { usePaths } from "@/lib/paths.ts";
import { zh } from "@/lib/spacing.ts";

const tab =
  "inline-flex h-7 items-center rounded-full px-3 text-label-md font-medium whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:ring-1 aria-[current=page]:ring-border";

/** Bot 页的整体：顶栏加当前标签的内容，占满主区域。参数同 `BotHeader`。 */
export function BotFrame({
  children,
  ...header
}: Parameters<typeof BotHeader>[0] & { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <BotHeader {...header} />
      {children}
    </div>
  );
}

/**
 * 顶栏。头像的神态跟着机器是否在线和 `bot.running`；没有机器（D1）时是空闲的神态。
 * @param props.machine 它所在的机器；没有机器时不传
 * @param props.routineCount 写在「例行任务」后面的数量；还不知道有几条时不传，就不写数量
 * @param props.deliverableCount 写在「成果」后面的数量（D2），同上
 */
export function BotHeader({
  bot,
  machine,
  routineCount = 0,
  deliverableCount = 0,
}: {
  bot: Bot;
  machine?: Machine;
  routineCount?: number;
  deliverableCount?: number;
}) {
  const paths = usePaths();
  const online = machine?.online ?? false;
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 md:px-5">
      <BotAvatar id={bot.id} size={28} mood={botLook(machine, bot.running).mood} />
      <div className="min-w-0">
        <h1 className="truncate text-title">{bot.name}</h1>
        <p className="truncate text-label-sm text-muted-foreground">
          {machine ? (
            <>
              {zh`在${machine.name}上`} · {online ? machine.os : "离线"}
            </>
          ) : (
            "没有机器"
          )}
        </p>
      </div>
      <nav aria-label="Bot 页" className="ml-auto flex gap-0.5 rounded-full bg-muted p-0.75">
        <NavLink end to={paths.bot(bot.id)} className={tab}>
          对话
        </NavLink>
        <NavLink to={paths.botRoutines(bot.id)} className={tab}>
          例行任务{routineCount > 0 && ` ${routineCount}`}
        </NavLink>
        <NavLink to={paths.botDeliverables(bot.id)} className={tab}>
          成果{deliverableCount > 0 && ` ${deliverableCount}`}
        </NavLink>
        <NavLink to={paths.botSettings(bot.id)} className={tab}>
          设置
        </NavLink>
      </nav>
    </header>
  );
}
