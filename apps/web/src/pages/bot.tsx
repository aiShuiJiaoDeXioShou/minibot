/**
 * Bot 页，全站的主界面：对话、例行任务、成果（D2）、设置四个标签，各有自己的地址（PRD P-2）。
 * Bot 可以没有机器（D1），这时 `machine` 是 `undefined`，各标签按离线显示。
 * 例行任务的列表在三个标签里都取：顶栏的「例行任务 N」和删除 Bot 时的确认都要它的数量；成果的列表同样都取，顶栏写「成果 N」。
 */
import type { Bot, Machine } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";
import { BotFrame } from "@/components/bot-header.tsx";
import { deliverableWhere } from "@/components/deliverable-list.tsx";
import { LoadError, Loading, NotFound } from "@/components/layout.tsx";
import { errorText } from "@/lib/api.ts";
import { botPatch } from "@/lib/bot-form.ts";
import { isRunning } from "@/lib/messages.ts";
import { usePaths } from "@/lib/paths.ts";
import { routineTarget, routineTargetText } from "@/lib/routines.ts";
import { membersQuery } from "@/lib/queries/account.ts";
import { botsQuery, useDeleteBot, useUpdateBot } from "@/lib/queries/bots.ts";
import { chatsQuery } from "@/lib/queries/chats.ts";
import { botDeliverablesQuery, useDeleteDeliverable } from "@/lib/queries/deliverables.ts";
import { machinesQuery } from "@/lib/queries/machines.ts";
import {
  routinesQuery,
  useDeleteRoutine,
  useToggleRoutine,
  useTriggerRoutine,
} from "@/lib/queries/routines.ts";
import { providersQuery, settingsQuery } from "@/lib/queries/settings.ts";
import { useConversation } from "@/lib/use-conversation.ts";
import { useNow } from "@/lib/use-now.ts";
import { BotChatView } from "@/views/bot-chat.tsx";
import { BotDeliverablesView } from "@/views/bot-deliverables.tsx";
import { BotRoutinesView } from "@/views/bot-routines.tsx";
import { BotSettingsView } from "@/views/bot-settings.tsx";

function ChatTab({ bot, machine }: { bot: Bot; machine: Machine | undefined }) {
  const now = useNow(false);
  const c = useConversation(bot.chatId);
  if (c.loading)
    return c.error ? <LoadError what="对话" error={c.error} onRetry={c.retry} /> : <Loading />;
  return (
    <BotChatView
      key={bot.chatId}
      bot={bot}
      machine={machine}
      running={c.messages.some((m) => isRunning(m, bot.id))}
      messages={c.messages}
      older={c.older}
      dir={c.dir}
      now={now}
      onSend={c.onSend}
      onStop={c.onStop}
    />
  );
}

function RoutinesTab({ bot }: { bot: Bot }) {
  const paths = usePaths();
  const navigate = useNavigate();
  const now = useNow(false);
  const routines = useQuery(routinesQuery(bot.id));
  const chats = useQuery(chatsQuery);
  const bots = useQuery(botsQuery);
  const members = useQuery(membersQuery);
  const toggle = useToggleRoutine();
  const remove = useDeleteRoutine();
  const trigger = useTriggerRoutine();
  if (!routines.data)
    return routines.isError ? (
      <LoadError
        what="例行任务"
        error={errorText(routines.error)}
        onRetry={() => void routines.refetch()}
      />
    ) : (
      <Loading />
    );
  const list = routines.data;
  const find = (id: string) => {
    const routine = list.find((r) => r.id === id);
    // 列表里的卡片都来自同一份数据，找不到只可能是刚被别人删掉、列表还没刷新。
    if (!routine) throw new Error("这条例行任务已经被删除了");
    return routine;
  };
  return (
    <BotRoutinesView
      bot={bot}
      routines={list}
      mentions={
        new Set([
          ...(bots.data ?? []).map((b) => b.name),
          ...(members.data ?? []).map((m) => m.name),
        ])
      }
      now={now}
      chatName={(chatId) => routineTargetText(routineTarget({ chatId }, bot, chats.data))}
      onToggle={(id, enabled) => toggle.mutateAsync({ id, enabled })}
      onDelete={(id) => remove.mutateAsync(find(id))}
      onTrigger={async (id) => {
        const routine = find(id);
        await trigger.mutateAsync(routine);
        const target = routineTarget(routine, bot, chats.data);
        // 目标群聊已经被删掉时留在这一页：触发的结果只能从列表里的「上次」看。
        if (target.kind === "own") await navigate(paths.bot(bot.id));
        else if (target.kind === "group") await navigate(paths.chat(target.chatId));
      }}
    />
  );
}

function DeliverablesTab({ bot }: { bot: Bot }) {
  const paths = usePaths();
  const now = useNow(false);
  const items = useQuery(botDeliverablesQuery(bot.id));
  const chats = useQuery(chatsQuery);
  const settings = useQuery(settingsQuery);
  const remove = useDeleteDeliverable();
  if (!items.data || !chats.data || !settings.data) {
    const failed = [items, chats, settings].find((q) => q.isError);
    return failed ? (
      <LoadError
        what="成果"
        error={errorText(failed.error)}
        onRetry={() => void failed.refetch()}
      />
    ) : (
      <Loading />
    );
  }
  const chatList = chats.data;
  return (
    <BotDeliverablesView
      bot={bot}
      items={items.data}
      now={now}
      timezone={settings.data.timezone}
      where={(item) => deliverableWhere(item, chatList, paths)}
      onDelete={(item) => remove.mutateAsync(item.id)}
    />
  );
}

function SettingsTab({
  bot,
  machine,
  routineCount,
}: {
  bot: Bot;
  machine: Machine | undefined;
  routineCount: number | undefined;
}) {
  const paths = usePaths();
  const navigate = useNavigate();
  const now = useNow(false);
  const bots = useQuery(botsQuery);
  const providers = useQuery(providersQuery);
  const settings = useQuery(settingsQuery);
  const machines = useQuery(machinesQuery);
  const updateBot = useUpdateBot();
  const deleteBot = useDeleteBot();
  if (!providers.data || !settings.data) {
    const failed = [providers, settings].find((q) => q.isError);
    return failed ? (
      <LoadError
        what="可选的模型"
        error={errorText(failed.error)}
        onRetry={() => void failed.refetch()}
      />
    ) : (
      <Loading />
    );
  }
  return (
    <BotSettingsView
      key={bot.id}
      bot={bot}
      machine={machine}
      machines={machines.data ?? []}
      providers={providers.data}
      defaultModel={settings.data.defaultModel}
      takenNames={new Set(bots.data?.filter((b) => b.id !== bot.id).map((b) => b.name))}
      routineCount={routineCount}
      now={now}
      onSave={(draft) => updateBot.mutateAsync({ id: bot.id, ...botPatch(bot, draft) })}
      onMove={(machineId) => updateBot.mutateAsync({ id: bot.id, machineId })}
      onDelete={async () => {
        await deleteBot.mutateAsync(bot.id);
        await navigate(paths.home);
      }}
    />
  );
}

/**
 * Bot 页。
 * @param props.tab 当前是哪个标签，由路由表按地址给
 */
export function BotPage({ tab }: { tab: "chat" | "routines" | "deliverables" | "settings" }) {
  const { botId } = useParams();
  const bots = useQuery(botsQuery);
  const machines = useQuery(machinesQuery);
  // 只在 Bot 还在列表里时取：删掉这个 Bot 后、跳走之前，页面还会再渲染一次，这时不能再请求它的例行任务。
  const known = Boolean(botId && bots.data?.some((b) => b.id === botId));
  const routines = useQuery({ ...routinesQuery(botId ?? ""), enabled: known });
  const deliverables = useQuery({ ...botDeliverablesQuery(botId ?? ""), enabled: known });
  if (!bots.data || !machines.data) {
    const failed = [bots, machines].find((q) => q.isError);
    return failed ? (
      <LoadError
        what="这个 Bot"
        error={errorText(failed.error)}
        onRetry={() => void failed.refetch()}
      />
    ) : (
      <Loading />
    );
  }
  const bot = bots.data.find((b) => b.id === botId);
  if (!bot) return <NotFound what=" Bot" />;
  const machine = machines.data.find((m) => m.id === bot.machineId);
  const routineCount = routines.data?.length;
  return (
    <BotFrame
      bot={bot}
      machine={machine}
      routineCount={routineCount}
      deliverableCount={deliverables.data?.length}
    >
      {tab === "chat" && <ChatTab bot={bot} machine={machine} />}
      {tab === "routines" && <RoutinesTab key={bot.id} bot={bot} />}
      {tab === "deliverables" && <DeliverablesTab key={bot.id} bot={bot} />}
      {tab === "settings" && (
        <SettingsTab bot={bot} machine={machine} routineCount={routineCount} />
      )}
    </BotFrame>
  );
}
