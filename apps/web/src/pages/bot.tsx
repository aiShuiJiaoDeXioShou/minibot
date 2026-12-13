/**
 * Bot 页，全站的主界面：对话、例行任务、设置三个标签，各有自己的地址（PRD P-2）。
 * 这一版只接上了「设置」；「对话」和「例行任务」保留标签和外框，内容区是占位。
 */
import type { Bot, Machine } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";
import { BotFrame } from "@/components/bot-header.tsx";
import { EmptyState, LoadError, Loading, NotFound } from "@/components/layout.tsx";
import { errorText } from "@/lib/api.ts";
import { botPatch } from "@/lib/bot-form.ts";
import { usePaths } from "@/lib/paths.ts";
import { botsQuery, useDeleteBot, useUpdateBot } from "@/lib/queries/bots.ts";
import { machinesQuery } from "@/lib/queries/machines.ts";
import { providersQuery, settingsQuery } from "@/lib/queries/settings.ts";
import { useNow } from "@/lib/use-now.ts";
import { BotSettingsView } from "@/views/bot-settings.tsx";

function SettingsTab({ bot, machine }: { bot: Bot; machine: Machine }) {
  const paths = usePaths();
  const navigate = useNavigate();
  const now = useNow(false);
  const bots = useQuery(botsQuery);
  const providers = useQuery(providersQuery);
  const settings = useQuery(settingsQuery);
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
      providers={providers.data}
      defaultModel={settings.data.defaultModel}
      takenNames={new Set(bots.data?.filter((b) => b.id !== bot.id).map((b) => b.name))}
      // shortcut: 删除确认里「会一起删掉几条例行任务」的数量没有传，由接上「例行任务」的任务补上。
      now={now}
      onSave={(draft) => updateBot.mutateAsync({ id: bot.id, ...botPatch(bot, draft) })}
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
export function BotPage({ tab }: { tab: "chat" | "routines" | "settings" }) {
  const { botId } = useParams();
  const bots = useQuery(botsQuery);
  const machines = useQuery(machinesQuery);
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
  const machine = machines.data.find((m) => m.id === bot?.machineId);
  if (!bot || !machine) return <NotFound what=" Bot" />;
  return (
    // shortcut: 「例行任务」标签后面的数量（`routineCount`）没有传，由接上「例行任务」的任务补上。
    <BotFrame bot={bot} machine={machine}>
      {tab === "chat" && (
        // shortcut: 对话还没有接上，由后续的任务换成 `BotChatView`（取消息、发送、停止、`/ws` 上的流式输出）。
        <EmptyState
          botId={bot.id}
          mood={machine.online ? "idle" : "offline"}
          title={`和 ${bot.name} 的对话`}
        >
          在这里直接说要它做什么，它会在 {machine.name}{" "}
          上执行，并把过程和结果回在这里。这一版的网页还没有接上对话。
        </EmptyState>
      )}
      {tab === "routines" && (
        // shortcut: 例行任务还没有接上，由后续的任务换成 `BotRoutinesView`（列表、启用停用、立即触发、删除）。
        <EmptyState
          botId={bot.id}
          mood={machine.online ? "idle" : "offline"}
          title={`${bot.name} 的例行任务`}
        >
          它名下的定时和 webhook
          会列在这里，可以停用、立即触发、删除。这一版的网页还没有接上例行任务。
        </EmptyState>
      )}
      {tab === "settings" && <SettingsTab bot={bot} machine={machine} />}
    </BotFrame>
  );
}
