/**
 * 群聊页：成员自己建的对话，里面可以 @ 任意 Bot（PRD C-1）。
 * 这一版只有顶栏；消息区是占位。
 */
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import {
  EmptyState,
  LoadError,
  Loading,
  NotFound,
  PLACEHOLDER_BOT_ID,
} from "@/components/layout.tsx";
import { errorText } from "@/lib/api.ts";
import { chatsQuery } from "@/lib/queries/chats.ts";
import { GroupChatHeader } from "@/views/group-chat.tsx";

/** 群聊页。地址里的 id 不是群聊（是某个 Bot 自己的对话，或者不存在）时显示找不到。 */
export function ChatPage() {
  const { chatId } = useParams();
  const chats = useQuery(chatsQuery);
  if (!chats.data)
    return chats.isError ? (
      <LoadError
        what="这个群聊"
        error={errorText(chats.error)}
        onRetry={() => void chats.refetch()}
      />
    ) : (
      <Loading />
    );
  const chat = chats.data.find((c) => c.id === chatId);
  if (chat?.kind !== "group") return <NotFound what="群聊" />;
  return (
    <div className="flex h-full flex-col">
      {/* shortcut: 顶栏右边「在这个群聊里说过话的 Bot」要从消息里算，消息还没有接上，先不显示。 */}
      <GroupChatHeader chat={chat} bots={[]} />
      {/* shortcut: 群聊的消息还没有接上，由后续的任务换成 `GroupChatView`（取消息、发送、停止、`/ws` 上的流式输出）。 */}
      <EmptyState botId={PLACEHOLDER_BOT_ID} title={`群聊 # ${chat.name}`}>
        在这里写要做的事，@ 一个或几个 Bot
        让它们来做，全团队都能看到。这一版的网页还没有接上群聊的消息。
      </EmptyState>
    </div>
  );
}
