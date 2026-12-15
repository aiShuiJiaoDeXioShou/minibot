/**
 * 群聊页：成员自己建的对话，里面可以 @ 任意 Bot（PRD C-1、C-2）。
 * 顶栏右边「在这个群聊里说过话的 Bot」从已经取到的消息里算，只取了最新一页时可能不全。
 */
import type { Chat } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { LoadError, Loading, NotFound } from "@/components/layout.tsx";
import { errorText } from "@/lib/api.ts";
import { chatsQuery } from "@/lib/queries/chats.ts";
import { useConversation } from "@/lib/use-conversation.ts";
import { useNow } from "@/lib/use-now.ts";
import { GroupChatHeader, GroupChatView } from "@/views/group-chat.tsx";

function GroupChat({ chat }: { chat: Extract<Chat, { kind: "group" }> }) {
  const now = useNow(false);
  const c = useConversation(chat.id);
  if (c.loading)
    return (
      <div className="flex h-full flex-col">
        <GroupChatHeader chat={chat} bots={[]} />
        {c.error ? <LoadError what="消息" error={c.error} onRetry={c.retry} /> : <Loading />}
      </div>
    );
  return (
    <GroupChatView
      chat={chat}
      messages={c.messages}
      older={c.older}
      dir={c.dir}
      now={now}
      candidates={c.candidates}
      onSend={c.onSend}
      onStop={c.onStop}
    />
  );
}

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
  return <GroupChat key={chat.id} chat={chat} />;
}
