/**
 * 看板「概况」（D6）：每个 Bot 一行——所在的机器和状态、现在在做什么、最近一次活动、下一次例行任务、几条例行任务 / 技能 / 连接 / 成果。
 * 点一行进这个 Bot。数据来自 `GET /api/overview`（`Overview`）加 Bot、机器、成员和对话列表。
 *
 * 宽屏是一张表；窄屏（`md` 以下）每个 Bot 一张卡片，四个数字排成一行。「执行中」以 `Bot.running` 和 `work` 有没有内容为准，
 * 两者任一为真都算：`work` 里找不到交给它的人时那一项不列，但 Bot 仍在执行。
 * 正在做的事点了去它所在的对话（回复在对话最底下）；四个数字各自点了去例行任务、看板的技能和连接、Bot 的成果。
 */
import type {
  Bot,
  BotOverview,
  BotWork,
  Chat,
  Machine,
  Member,
  Overview,
} from "@minibot/protocol/api";
import type { MouseEvent } from "react";
import { Link, useNavigate } from "react-router";
import { BotAvatar, type BotMood } from "#components/graphics/bot-avatar.tsx";
import { EmptyState, PLACEHOLDER_BOT_ID } from "#components/layout/layout.tsx";
import { RunBadge } from "#components/status.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Card } from "#components/ui/card.tsx";
import { formatTime } from "#lib/text/format.ts";
import { usePaths } from "#lib/paths.ts";
import { zh } from "#lib/text/spacing.ts";
import { cn } from "#lib/utils.ts";

type Lookup = {
  machines: Map<string, Machine>;
  members: Map<string, Member>;
  chats: Map<string, Chat>;
};

// 一件正在做的事的说法：「小王在「巡检」里交给它」「小王在对话里交给它」「例行任务「每日巡检」」。
function workText(work: BotWork, look: Lookup): string {
  if (work.by.kind === "routine") return `例行任务「${work.by.name}」`;
  const who = look.members.get(work.by.id)?.name ?? "已移除的成员";
  const chat = look.chats.get(work.chatId);
  const where = chat?.kind === "group" ? zh`在「${chat.name}」里` : "在对话里";
  return zh`${who}${where}交给它`;
}

const stop = (e: MouseEvent) => e.stopPropagation();

function mood(machine: Machine | undefined, busy: boolean): BotMood {
  if (busy) return "working";
  return machine?.online ? "idle" : "offline";
}

/** 所在的机器：「file-server · 在线」；没有机器时写「没有机器」。 */
function MachineCell({ machine }: { machine: Machine | undefined }) {
  if (!machine) return <span className="text-muted-foreground">没有机器</span>;
  return (
    <span>
      {machine.name}
      <span className="text-muted-foreground"> · {machine.online ? "在线" : "离线"}</span>
    </span>
  );
}

/** 现在：状态标签，执行中时下面每个任务一行，点了去那条对话。 */
function NowCell({
  bot,
  row,
  busy,
  look,
}: {
  bot: Bot;
  row: BotOverview | undefined;
  busy: boolean;
  look: Lookup;
}) {
  const paths = usePaths();
  const chatPath = (chatId: string) =>
    chatId === bot.chatId ? paths.bot(bot.id) : paths.chat(chatId);
  return (
    <div className="flex flex-col items-start gap-1">
      {busy ? <RunBadge status="running" /> : <Badge>空闲</Badge>}
      {row?.work.map((work) => (
        <Link
          key={work.runId}
          to={chatPath(work.chatId)}
          onClick={stop}
          className="text-label-sm text-muted-foreground hover:text-foreground hover:underline"
        >
          {workText(work, look)}
        </Link>
      ))}
    </div>
  );
}

const COUNT_LABELS = [
  ["routines", "例行任务"],
  ["skills", "技能"],
  ["connections", "连接"],
  ["deliverables", "成果"],
] as const;

type CountKey = (typeof COUNT_LABELS)[number][0];

function useCountPath() {
  const paths = usePaths();
  return (key: CountKey, botId: string) =>
    key === "routines"
      ? paths.botRoutines(botId)
      : key === "deliverables"
        ? paths.botDeliverables(botId)
        : paths.board(key);
}

/** 一个数字，点了去对应的地方。0 用最淡的颜色。 */
function Count({ value, to, label }: { value: number; to: string; label: string }) {
  return (
    <Link
      to={to}
      onClick={stop}
      aria-label={`${label} ${value}`}
      className={cn(
        "tabular-nums hover:underline",
        value === 0 ? "text-faint-foreground" : "text-foreground",
      )}
    >
      {value}
    </Link>
  );
}

const time = (at: number | undefined, now: number) =>
  at === undefined ? "—" : formatTime(at, now);

/**
 * 「概况」标签的内容。
 * @param props.overview 每个 Bot 一行的概况（`GET /api/overview`）
 * @param props.bots Bot 列表：名称、所在的机器、是否在执行、自己的对话
 * @param props.now 显示时间用的当前时刻
 */
export function BoardOverviewView({
  overview,
  bots,
  machines,
  members,
  chats,
  now,
}: {
  overview: Overview;
  bots: readonly Bot[];
  machines: readonly Machine[];
  members: readonly Member[];
  chats: readonly Chat[];
  now: number;
}) {
  const paths = usePaths();
  const navigate = useNavigate();
  const countPath = useCountPath();
  if (bots.length === 0)
    return (
      <EmptyState botId={PLACEHOLDER_BOT_ID} title="还没有 Bot。">
        点侧栏「Bot」旁边的 + 新建一个。
      </EmptyState>
    );
  const look: Lookup = {
    machines: new Map(machines.map((m) => [m.id, m])),
    members: new Map(members.map((m) => [m.id, m])),
    chats: new Map(chats.map((c) => [c.id, c])),
  };
  const rows = new Map(overview.bots.map((r) => [r.botId, r]));
  const items = bots.map((bot) => {
    const row = rows.get(bot.id);
    const machine = bot.machineId ? look.machines.get(bot.machineId) : undefined;
    const busy = bot.running || Boolean(row?.work.length);
    return { bot, row, machine, busy };
  });

  const count = (bot: Bot, row: BotOverview | undefined, key: CountKey, label: string) => (
    <Count value={row?.counts[key] ?? 0} to={countPath(key, bot.id)} label={label} />
  );

  return (
    <>
      {/* 宽屏：一张表。relative：表头里 sr-only 的字是绝对定位的，没有它会以页面为准撑出横向滚动条。 */}
      <Card className="relative hidden overflow-x-auto p-1 md:block">
        <table className="w-full text-body-sm">
          <thead>
            <tr className="border-b text-left text-label-md whitespace-nowrap text-muted-foreground">
              <th className="px-3 py-2 font-normal">Bot</th>
              <th className="px-3 py-2 font-normal">所在的机器</th>
              <th className="px-3 py-2 font-normal">现在</th>
              <th className="px-3 py-2 font-normal">最近活动</th>
              <th className="px-3 py-2 font-normal">下次例行任务</th>
              {COUNT_LABELS.map(([key, label]) => (
                <th key={key} className="px-3 py-2 text-right font-normal">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map(({ bot, row, machine, busy }) => (
              <tr
                key={bot.id}
                onClick={() => void navigate(paths.bot(bot.id))}
                className="cursor-pointer border-b align-top last:border-0 hover:bg-accent"
              >
                <td className="px-3 py-2.5">
                  <Link
                    to={paths.bot(bot.id)}
                    onClick={stop}
                    className="inline-flex items-center gap-2 font-medium whitespace-nowrap"
                  >
                    <BotAvatar id={bot.id} size={20} mood={mood(machine, busy)} />
                    {bot.name}
                  </Link>
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <MachineCell machine={machine} />
                </td>
                <td className="px-3 py-2.5">
                  <NowCell bot={bot} row={row} busy={busy} look={look} />
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                  {time(row?.lastActiveAt, now)}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                  {time(row?.nextRoutineAt, now)}
                </td>
                {COUNT_LABELS.map(([key, label]) => (
                  <td key={key} className="px-3 py-2.5 text-right">
                    {count(bot, row, key, label)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* 窄屏：每个 Bot 一张卡片。 */}
      <div className="flex flex-col gap-3 md:hidden">
        {items.map(({ bot, row, machine, busy }) => (
          <Card
            key={bot.id}
            role="link"
            tabIndex={0}
            onClick={() => void navigate(paths.bot(bot.id))}
            onKeyDown={(e) => e.key === "Enter" && void navigate(paths.bot(bot.id))}
            className="cursor-pointer gap-3 hover:bg-accent"
          >
            <div className="flex items-center gap-2">
              <BotAvatar id={bot.id} size={20} mood={mood(machine, busy)} />
              <span className="min-w-0 truncate font-medium">{bot.name}</span>
              <span className="ml-auto text-body-sm">
                <MachineCell machine={machine} />
              </span>
            </div>
            <NowCell bot={bot} row={row} busy={busy} look={look} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-label-md">
              <dt className="text-muted-foreground">最近活动</dt>
              <dd>{time(row?.lastActiveAt, now)}</dd>
              <dt className="text-muted-foreground">下次例行任务</dt>
              <dd>{time(row?.nextRoutineAt, now)}</dd>
            </dl>
            <p className="flex flex-wrap gap-x-1.5 text-label-md text-muted-foreground">
              {COUNT_LABELS.map(([key, label]) => (
                <span key={key} className="whitespace-nowrap">
                  {key !== "routines" && "· "}
                  {label} {count(bot, row, key, label)}
                </span>
              ))}
            </p>
          </Card>
        ))}
      </div>
    </>
  );
}
