/**
 * 群聊（PRD C-1、C-2）：一条按时间排列的消息流，没有线程。只接收数据和回调，不取数据：正式页面和设计稿共用它。
 * 在这里发消息要 @ 一个或几个 Bot 才会有 Bot 来做；Bot 正在这个群聊里执行时再 @ 它，等于插话（PRD C-4）。
 */
import { BotAvatar } from "@/components/bot-avatar.tsx";
import { ChatPane } from "@/components/chat/chat-pane.tsx";
import { Composer, type MentionCandidate } from "@/components/chat/composer.tsx";
import { Conversation, type ConversationDirectory } from "@/components/chat/conversation.tsx";
import type { Chat, Message } from "@/lib/model.ts";

type GroupChat = Extract<Chat, { kind: "group" }>;

/** 顶栏最多画几个 Bot 的头像，多出来的写成「+2」。 */
const MAX_AVATARS = 5;

function ChatHeader({
  chat,
  botIds,
  dir,
}: {
  chat: GroupChat;
  botIds: readonly string[];
  dir: ConversationDirectory;
}) {
  const names = botIds.map((id) => dir.bots.get(id)?.name ?? "已删除的 Bot").join("、");
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 md:px-5">
      <span className="inline-flex size-7 items-center justify-center rounded-full border bg-card">
        #
      </span>
      <h1 className="min-w-0 flex-1 truncate text-title">{chat.name}</h1>
      {botIds.length > 0 && (
        <div
          role="img"
          aria-label={`在这个群聊里说过话的 Bot：${names}`}
          title={names}
          className="flex shrink-0 items-center gap-1.5 text-label-sm text-muted-foreground"
        >
          <span className="flex -space-x-1.5">
            {botIds.slice(0, MAX_AVATARS).map((id) => (
              <BotAvatar
                key={id}
                id={id}
                size={28}
                mood={dir.offline.has(id) ? "offline" : "idle"}
              />
            ))}
          </span>
          {botIds.length > MAX_AVATARS && <span>+{botIds.length - MAX_AVATARS}</span>}
        </div>
      )}
    </header>
  );
}

/**
 * @param props.messages 这个群聊的全部消息，按时间从早到晚
 * @param props.onSend 发一条消息；里面 @ 到的 Bot 由调用方唤醒
 * @param props.onStop 停止一次任务
 */
export function GroupChatView({
  chat,
  messages,
  dir,
  now,
  candidates,
  onSend,
  onStop,
}: {
  chat: GroupChat;
  messages: readonly Message[];
  dir: ConversationDirectory;
  now: number;
  candidates: readonly MentionCandidate[];
  onSend: (text: string) => void;
  onStop: (runId: string) => void;
}) {
  const botIds = [
    ...new Set(
      messages.flatMap((m) =>
        m.author.kind === "member" ? [] : [m.author.kind === "bot" ? m.author.id : m.author.botId],
      ),
    ),
  ];
  return (
    <div className="flex h-full flex-col">
      <ChatHeader chat={chat} botIds={botIds} dir={dir} />
      <ChatPane
        footer={
          <Composer placeholder="@ 一个 Bot 让它来做" candidates={candidates} onSend={onSend} />
        }
      >
        {messages.length === 0 ? (
          <p className="py-12 text-center text-body-sm text-muted-foreground">
            还没有消息。在下面写要做的事，@ 一个或几个 Bot 让它们来做。
          </p>
        ) : (
          <Conversation messages={messages} variant="group" dir={dir} now={now} onStop={onStop} />
        )}
      </ChatPane>
    </div>
  );
}
