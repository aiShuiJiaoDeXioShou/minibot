/**
 * 侧栏（PRD P-1，DESIGN.md「侧栏的行」一条）：最上面是 Bot 列表，其下是群聊，底部是机器、团队记忆、设置和当前成员。
 * 只负责显示和跳转，数据由外层给。当前页面对应的那一行由 react-router 的 NavLink 标成 aria-current。
 */
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { BotAvatar, botTextColor, MemberAvatar } from "@/components/bot-avatar.tsx";
import { Icon, type IconName } from "@/components/icon.tsx";
import { Logo } from "@/components/logo.tsx";
import { WorkingDots } from "@/components/status.tsx";
import { Button } from "@/components/ui/button.tsx";
import { formatTime } from "@/lib/format.ts";
import type { Bot, Chat, Machine, Member } from "@/lib/model.ts";
import { usePaths } from "@/lib/paths.ts";

/** 侧栏里的一个 Bot。`running` 表示它此刻有任务在执行；`lastAt` 是它最近一次说话的时间。 */
export type SidebarBot = { bot: Bot; machine: Machine; running: boolean; lastAt?: number };

const row =
  "flex items-center gap-3 rounded-lg px-2.5 hover:bg-accent aria-[current=page]:bg-accent";

function Round({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex size-7.5 shrink-0 items-center justify-center rounded-full border bg-card text-foreground">
      {children}
    </span>
  );
}

function GroupTitle({
  title,
  action,
  onAction,
}: {
  title: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex h-9 items-center justify-between pr-1 pl-2.5 text-label-md text-muted-foreground">
      {title}
      <Button variant="ghost" size="icon-sm" aria-label={action} onClick={onAction}>
        <Icon name="plus" />
      </Button>
    </div>
  );
}

/**
 * 侧栏。
 * @param props.now 显示最近说话时间用的当前时刻
 * @param props.onNewBot 点了 Bot 标题旁的「+」
 * @param props.onNewChat 点了群聊标题旁的「+」
 */
export function Sidebar({
  bots,
  chats,
  me,
  now,
  onNewBot,
  onNewChat,
}: {
  bots: readonly SidebarBot[];
  chats: readonly Extract<Chat, { kind: "group" }>[];
  me: Member;
  now: number;
  onNewBot: () => void;
  onNewChat: () => void;
}) {
  const paths = usePaths();
  const footer: { to: string; label: string; icon: IconName }[] = [
    { to: paths.machines, label: "机器", icon: "machine" },
    { to: paths.memory, label: "团队记忆", icon: "memory" },
    { to: paths.settings, label: "设置", icon: "settings" },
  ];
  return (
    <nav
      aria-label="侧栏"
      className="flex h-full w-full flex-col gap-0.5 overflow-y-auto bg-sidebar p-2.5"
    >
      <div className="flex items-center gap-2 px-2.5 pt-1.5 pb-1">
        <Logo className="size-8" />
        <span className="text-title font-semibold">minibot</span>
      </div>
      <GroupTitle title="Bot" action="新建 Bot" onAction={onNewBot} />
      {bots.map(({ bot, machine, running, lastAt }) => (
        <NavLink key={bot.id} to={paths.bot(bot.id)} className={`${row} h-15`}>
          <BotAvatar
            id={bot.id}
            mood={!machine.online ? "offline" : running ? "working" : "idle"}
            presence={machine.online ? "online" : "offline"}
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-title">{bot.name}</span>
              {lastAt && (
                <span className="shrink-0 text-label-sm text-muted-foreground">
                  {formatTime(lastAt, now)}
                </span>
              )}
            </span>
            <span className="flex items-center gap-1.5 text-label-md text-muted-foreground">
              {running && <WorkingDots className={botTextColor(bot.id)} />}
              <span className="truncate">
                {machine.name} · {!machine.online ? "离线" : running ? "执行中" : "在线"}
              </span>
            </span>
          </span>
        </NavLink>
      ))}
      <GroupTitle title="群聊" action="新建群聊" onAction={onNewChat} />
      {chats.map((chat) => (
        <NavLink key={chat.id} to={paths.chat(chat.id)} className={`${row} h-10 text-body-sm`}>
          <Round>#</Round>
          <span className="truncate">{chat.name}</span>
        </NavLink>
      ))}
      <div className="mt-auto flex flex-col gap-0.5 pt-4">
        {footer.map((link) => (
          <NavLink key={link.to} to={link.to} className={`${row} h-10 text-body-sm`}>
            <Round>
              <Icon name={link.icon} />
            </Round>
            {link.label}
          </NavLink>
        ))}
        <div className="flex h-10 items-center gap-3 px-2.5 text-body-sm">
          <MemberAvatar name={me.name} size={30} />
          {me.name}
        </div>
      </div>
    </nav>
  );
}
