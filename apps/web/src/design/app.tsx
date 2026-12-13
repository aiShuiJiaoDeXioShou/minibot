/**
 * 设计稿：挂在 `/design` 下，用和正式版同一套页面组件（`views/`），数据来自 `design/store.ts` 的假后端。
 * 这里的每个容器只做三件事：从假数据里取出页面要的东西、把页面的回调接到假后端、处理跳转。
 * 正式版的页面（`pages/`）做的是同样的事，只是数据来自 server。
 * 由 routes.tsx 按需加载，正式页面的打包不含这些代码。
 */
import { type ReactNode, useMemo, useState } from "react";
import { Route, Routes, useNavigate, useParams } from "react-router";
import { BotFrame } from "@/components/bot-header.tsx";
import type { ConversationDirectory } from "@/components/chat/conversation.tsx";
import type { MentionCandidate } from "@/components/chat/composer.tsx";
import { NewBotDialog, NewChatDialog } from "@/components/create-dialogs.tsx";
import { EmptyState, Shell } from "@/components/layout.tsx";
import { ModelLoginDialog } from "@/components/model-login.tsx";
import { Sidebar } from "@/components/sidebar.tsx";
import { Gallery } from "@/design/gallery.tsx";
import { actions, useDesign } from "@/design/store.ts";
import type { Message } from "@/lib/model.ts";
import { PathBaseProvider, paths } from "@/lib/paths.ts";
import { useNow } from "@/lib/use-now.ts";
import { BotChatView } from "@/views/bot-chat.tsx";
import { BotRoutinesView } from "@/views/bot-routines.tsx";
import { BotSettingsView } from "@/views/bot-settings.tsx";
import { GroupChatView, ThreadView } from "@/views/group-chat.tsx";
import { type LastRun, MachinesView } from "@/views/machines.tsx";
import { MemoryView } from "@/views/memory.tsx";
import { LoginView, SetupView } from "@/views/onboarding.tsx";
import { SettingsView } from "@/views/settings.tsx";

const BASE = "/design";
const to = paths(BASE);
const TIMEZONES = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "America/Los_Angeles",
  "UTC",
];

function useDir(): ConversationDirectory {
  const s = useDesign();
  return useMemo(
    () => ({
      meId: s.meId,
      bots: new Map(s.bots.map((b) => [b.id, b])),
      members: new Map(s.members.map((m) => [m.id, m])),
      routines: new Map(s.routines.map((r) => [r.id, r])),
      offline: new Set(
        s.bots
          .filter((b) => !s.machines.find((m) => m.id === b.machineId)?.online)
          .map((b) => b.id),
      ),
    }),
    [s.meId, s.bots, s.members, s.routines, s.machines],
  );
}

function useRunningBots() {
  const { messages } = useDesign();
  return useMemo(
    () =>
      new Set(
        messages.flatMap((m) =>
          m.author.kind === "bot" && m.run?.status === "running" ? [m.author.id] : [],
        ),
      ),
    [messages],
  );
}

function useCandidates(): MentionCandidate[] {
  const s = useDesign();
  return s.bots.map((b) => {
    const machine = s.machines.find((m) => m.id === b.machineId);
    return {
      name: b.name,
      botId: b.id,
      detail: machine?.name ?? "",
      online: Boolean(machine?.online),
    };
  });
}

function NotFound({ what }: { what: string }) {
  return (
    <EmptyState botId="bot-host-35" mood="sad" title={`找不到这个${what}`}>
      它可能已经被删除了。
    </EmptyState>
  );
}

function DesignShell({ children }: { children: ReactNode }) {
  const s = useDesign();
  const running = useRunningBots();
  const now = useNow(false);
  const navigate = useNavigate();
  const [newBot, setNewBot] = useState(false);
  const [newChat, setNewChat] = useState(false);
  const lastAt = (chatId: string) => s.messages.findLast((m) => m.chatId === chatId)?.createdAt;
  const sidebar = (
    <Sidebar
      bots={s.bots.flatMap((bot) => {
        const machine = s.machines.find((m) => m.id === bot.machineId);
        return machine
          ? [{ bot, machine, running: running.has(bot.id), lastAt: lastAt(bot.chatId) }]
          : [];
      })}
      chats={s.chats.filter((c) => c.kind === "group")}
      me={s.members.find((m) => m.id === s.meId)!}
      now={now}
      onNewBot={() => setNewBot(true)}
      onNewChat={() => setNewChat(true)}
    />
  );
  return (
    <Shell sidebar={sidebar}>
      {children}
      <NewBotDialog
        open={newBot}
        onOpenChange={setNewBot}
        machines={s.machines}
        providers={s.providers}
        defaultModel={s.defaultModel ?? ""}
        takenNames={new Set(s.bots.map((b) => b.name))}
        onCreate={(draft) => navigate(to.bot(actions.createBot(draft)))}
      />
      <NewChatDialog
        open={newChat}
        onOpenChange={setNewChat}
        onCreate={(name) => navigate(to.chat(actions.createChat(name)))}
      />
    </Shell>
  );
}

function DesignBot({ tab }: { tab: "chat" | "routines" | "settings" }) {
  const s = useDesign();
  const dir = useDir();
  const running = useRunningBots();
  const now = useNow(false);
  const navigate = useNavigate();
  const { botId } = useParams();
  const bot = s.bots.find((b) => b.id === botId);
  const machine = s.machines.find((m) => m.id === bot?.machineId);
  if (!bot || !machine) return <NotFound what=" Bot" />;
  const routines = s.routines.filter((r) => r.botId === bot.id);
  const messages = s.messages.filter((m) => m.chatId === bot.chatId);
  const lastThread = messages.at(-1)?.threadId;
  const mentions = new Set([...s.bots.map((b) => b.name), ...s.members.map((m) => m.name)]);
  return (
    <BotFrame
      bot={bot}
      machine={machine}
      running={running.has(bot.id)}
      routineCount={routines.length}
    >
      {tab === "chat" && (
        <BotChatView
          bot={bot}
          machine={machine}
          running={running.has(bot.id)}
          messages={messages}
          dir={dir}
          now={now}
          onSend={(text, newTopic) =>
            actions.send(bot.chatId, text, newTopic ? undefined : lastThread)
          }
          onStop={actions.stop}
        />
      )}
      {tab === "routines" && (
        <BotRoutinesView
          bot={bot}
          routines={routines}
          mentions={mentions}
          now={now}
          chatName={(chatId) => {
            const chat = s.chats.find((c) => c.id === chatId);
            return chat?.kind === "group" ? `群聊 # ${chat.name}` : "自己的对话";
          }}
          onToggle={actions.setRoutineEnabled}
          onTrigger={(id) => {
            const r = s.routines.find((x) => x.id === id);
            const thread = actions.triggerRoutine(id);
            if (r && thread)
              navigate(r.chatId === bot.chatId ? to.bot(bot.id) : to.thread(r.chatId, thread));
          }}
          onDelete={actions.deleteRoutine}
        />
      )}
      {tab === "settings" && (
        <BotSettingsView
          key={bot.id}
          bot={bot}
          machine={machine}
          providers={s.providers}
          defaultModel={s.defaultModel ?? ""}
          takenNames={new Set(s.bots.filter((b) => b.id !== bot.id).map((b) => b.name))}
          routineCount={routines.length}
          onSave={(draft) => actions.updateBot(bot.id, draft)}
          onDelete={() => {
            actions.deleteBot(bot.id);
            navigate(to.home);
          }}
        />
      )}
    </BotFrame>
  );
}

function threadsOf(messages: readonly Message[]) {
  const byThread = new Map<string, Message[]>();
  for (const m of messages) byThread.set(m.threadId, [...(byThread.get(m.threadId) ?? []), m]);
  return [...byThread.values()].map(([root, ...replies]) => ({ root: root!, replies }));
}

function DesignChat() {
  const s = useDesign();
  const dir = useDir();
  const candidates = useCandidates();
  const now = useNow(false);
  const navigate = useNavigate();
  const { chatId } = useParams();
  const chat = s.chats.find((c) => c.id === chatId);
  if (chat?.kind !== "group") return <NotFound what="群聊" />;
  return (
    <GroupChatView
      chat={chat}
      threads={threadsOf(s.messages.filter((m) => m.chatId === chat.id)).toReversed()}
      dir={dir}
      now={now}
      candidates={candidates}
      onSend={(text) => navigate(to.thread(chat.id, actions.send(chat.id, text)))}
    />
  );
}

function DesignThread() {
  const s = useDesign();
  const dir = useDir();
  const candidates = useCandidates();
  const now = useNow(false);
  const { chatId, threadId } = useParams();
  const chat = s.chats.find((c) => c.id === chatId);
  const messages = s.messages.filter((m) => m.threadId === threadId);
  if (chat?.kind !== "group" || !threadId || messages.length === 0) return <NotFound what="线程" />;
  return (
    <ThreadView
      chat={chat}
      messages={messages}
      dir={dir}
      now={now}
      candidates={candidates}
      onSend={(text) => actions.send(chat.id, text, threadId)}
      onStop={actions.stop}
    />
  );
}

function DesignMachines() {
  const s = useDesign();
  const now = useNow(false);
  const navigate = useNavigate();
  const [newBotOn, setNewBotOn] = useState<string>();
  const lastRuns = new Map<string, LastRun>();
  for (const m of s.messages) {
    if (m.author.kind !== "bot" || !m.run) continue;
    const authorId = m.author.id;
    const machineId = s.bots.find((b) => b.id === authorId)?.machineId;
    if (machineId) lastRuns.set(machineId, { status: m.run.status, at: m.run.startedAt });
  }
  return (
    <>
      <MachinesView
        machines={s.machines}
        bots={s.bots}
        lastRuns={lastRuns}
        addCommands={{
          binary: `minibot-runner \\\n  --server ${s.serverUrl} \\\n  --key ${s.joinKey} \\\n  --install-service`,
          npm: `npm i -g @linghe/minibot\nminibot runner \\\n  --server ${s.serverUrl} \\\n  --key ${s.joinKey} \\\n  --install-service`,
        }}
        now={now}
        onRename={actions.renameMachine}
        onRemove={actions.removeMachine}
        onNewBot={setNewBotOn}
      />
      <NewBotDialog
        open={Boolean(newBotOn)}
        onOpenChange={(open) => !open && setNewBotOn(undefined)}
        machineId={newBotOn}
        machines={s.machines}
        providers={s.providers}
        defaultModel={s.defaultModel ?? ""}
        takenNames={new Set(s.bots.map((b) => b.name))}
        onCreate={(draft) => navigate(to.bot(actions.createBot(draft)))}
      />
    </>
  );
}

function DesignMemory() {
  const { memory } = useDesign();
  return <MemoryView key={memory} text={memory} onSave={actions.saveMemory} />;
}

function LoginDialog() {
  const s = useDesign();
  return (
    <ModelLoginDialog
      provider={s.providers.find((p) => p.id === s.login?.providerId)}
      step={s.login?.step}
      onAnswer={actions.answer}
      onClose={actions.closeLogin}
    />
  );
}

function DesignSettings() {
  const s = useDesign();
  return (
    <>
      <SettingsView
        providers={s.providers}
        defaultModel={s.defaultModel}
        timezone={s.timezone}
        timezones={TIMEZONES}
        joinKey={s.joinKey}
        members={s.members}
        inviteLink={s.inviteLink}
        onConnect={actions.connect}
        onDisconnect={actions.disconnect}
        onDefaultModel={actions.setDefaultModel}
        onTimezone={actions.setTimezone}
        onInvite={actions.createInvite}
      />
      <LoginDialog />
    </>
  );
}

function DesignSetup() {
  const s = useDesign();
  const navigate = useNavigate();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  return (
    <>
      <SetupView
        step={step}
        hostBotId="bot-host-35"
        providers={s.providers}
        defaultModel={s.defaultModel}
        onCreateAccount={() => setStep(1)}
        onConnect={actions.connect}
        onNext={() => setStep(2)}
        onDefaultModel={actions.setDefaultModel}
        onFinish={() => navigate(to.bot("bot-host-35"))}
      />
      <LoginDialog />
    </>
  );
}

function DesignLogin({ mode }: { mode: "login" | "invite" }) {
  const navigate = useNavigate();
  const [error, setError] = useState<string>();
  return (
    <LoginView
      mode={mode}
      hostBotId="bot-host-35"
      error={error}
      onSubmit={(account) =>
        account.password === "wrongpass"
          ? setError("邮箱或密码不对。")
          : navigate(to.bot("bot-host-35"))
      }
    />
  );
}

const page = (element: ReactNode) => <DesignShell>{element}</DesignShell>;

/** 设计稿的入口组件，由 routes.tsx 挂在 `/design/*`。 */
export default function DesignApp() {
  return (
    <PathBaseProvider value={BASE}>
      <Routes>
        <Route path="setup" element={<DesignSetup />} />
        <Route path="login" element={<DesignLogin mode="login" />} />
        <Route path="invite" element={<DesignLogin mode="invite" />} />
        <Route index element={page(<Gallery />)} />
        <Route path="bots/:botId" element={page(<DesignBot tab="chat" />)} />
        <Route path="bots/:botId/routines" element={page(<DesignBot tab="routines" />)} />
        <Route path="bots/:botId/settings" element={page(<DesignBot tab="settings" />)} />
        <Route path="chats/:chatId" element={page(<DesignChat />)} />
        <Route path="chats/:chatId/:threadId" element={page(<DesignThread />)} />
        <Route path="machines" element={page(<DesignMachines />)} />
        <Route path="memory" element={page(<DesignMemory />)} />
        <Route path="settings" element={page(<DesignSettings />)} />
        <Route path="*" element={page(<NotFound what="页面" />)} />
      </Routes>
    </PathBaseProvider>
  );
}
