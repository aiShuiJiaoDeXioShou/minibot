/**
 * 登录后的外框（PRD P-1）：左边是侧栏（Bot 列表、群聊列表、底部的几个入口和当前成员），右边是当前地址对应的页面。
 * 它挂着的时候保持和 server 的 `/ws` 连接，侧栏和各页面的数据由连接上的事件保持最新；标签页标题的未读条数和浏览器通知（D3）也由它挂着。
 */
import type { Member } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Outlet, useNavigate } from "react-router";
import { NewChatDialog } from "#components/bots/create-dialogs.tsx";
import { Shell } from "#components/layout/layout.tsx";
import { Sidebar } from "#components/layout/sidebar.tsx";
import { errorText } from "#lib/api.ts";
import { useLiveConnection, useLiveStatus } from "#lib/live/live.ts";
import { usePaths } from "#lib/paths.ts";
import { useLogout } from "#lib/account/queries.ts";
import { botQueries } from "#lib/bots/queries.ts";
import { chatQueries, useCreateChat } from "#lib/chats/queries.ts";
import { machineQueries } from "#lib/machines/queries.ts";
import { useNotifications } from "#lib/notify/use-notifications.ts";
import { useNow } from "#lib/use-now.ts";
import { NewBot } from "./new-bot.tsx";

/**
 * 外框。里面的页面由路由表决定，渲染在 `<Outlet />` 的位置。
 * @param props.me 当前登录的成员
 */
export function AppShell({ me }: { me: Member }) {
  useLiveConnection();
  useNotifications(me);
  const live = useLiveStatus();
  const paths = usePaths();
  const navigate = useNavigate();
  const now = useNow(false);
  const bots = useQuery(botQueries.list());
  const machines = useQuery(machineQueries.list());
  const chats = useQuery(chatQueries.list());
  const createChat = useCreateChat();
  const logout = useLogout();
  const [newBot, setNewBot] = useState(false);
  const [newChat, setNewChat] = useState(false);

  // 侧栏的一行要同时知道 Bot、它所在的机器和它的对话，三样都取到才画；有一样没取到就显示原因。
  const lists = [bots, machines, chats];
  const failed = lists.find((q) => q.isError && !q.data);
  const ready = bots.data && machines.data && chats.data;
  const sidebar = (
    <Sidebar
      bots={
        ready
          ? bots.data.map((bot) => {
              const machine = machines.data.find((m) => m.id === bot.machineId);
              const chat = chats.data.find((c) => c.id === bot.chatId);
              return { bot, machine, lastAt: chat?.lastMessageAt, unread: chat?.unread ?? false };
            })
          : undefined
      }
      chats={ready ? chats.data.filter((c) => c.kind === "group") : undefined}
      me={me}
      now={now}
      error={failed ? `Bot 和群聊没取到：${errorText(failed.error)}` : undefined}
      onRetry={() => {
        for (const q of lists) if (q.isError) void q.refetch();
      }}
      onNewBot={() => setNewBot(true)}
      onNewChat={() => setNewChat(true)}
      onLogout={() => logout.mutateAsync()}
    />
  );
  return (
    <Shell
      sidebar={sidebar}
      notice={
        live === "reconnecting" &&
        "和 server 的实时连接断了，正在重连。这期间页面上的状态可能不是最新的。"
      }
    >
      <Outlet />
      <NewBot open={newBot} onOpenChange={setNewBot} />
      <NewChatDialog
        open={newChat}
        onOpenChange={setNewChat}
        onCreate={async (name) => {
          const chat = await createChat.mutateAsync(name);
          await navigate(paths.chat(chat.id));
        }}
      />
    </Shell>
  );
}
