/**
 * 群聊（PRD C-1、C-2）：一个群聊里有多个线程。列表页显示每个线程的第一条消息和谁回复了；
 * 点进去是这个线程的完整对话。在列表页发消息开一个新线程，在线程里发消息是回复。
 */
import { Link } from "react-router";
import { BotAvatar, MemberAvatar } from "@/components/bot-avatar.tsx";
import { ChatPane } from "@/components/chat/chat-pane.tsx";
import { Composer, type MentionCandidate } from "@/components/chat/composer.tsx";
import { Conversation, type ConversationDirectory } from "@/components/chat/conversation.tsx";
import { Icon } from "@/components/icon.tsx";
import { InlineText } from "@/components/markdown.tsx";
import { WorkingDots } from "@/components/status.tsx";
import { formatTime } from "@/lib/format.ts";
import type { Chat, Message } from "@/lib/model.ts";
import { usePaths } from "@/lib/paths.ts";

type GroupChat = Extract<Chat, { kind: "group" }>;

/** 列表页里的一个线程：第一条消息加后面的回复。 */
export type ThreadSummary = { root: Message; replies: readonly Message[] };

const PLACEHOLDER = "@ 一个 Bot 让它来做";

function firstText(m: Message) {
  for (const p of m.parts)
    if (p.kind === "text" || p.kind === "notice") return p.text.split("\n")[0]!;
  return "";
}

function ChatHeader({ chat, threadTitle }: { chat: GroupChat; threadTitle?: string }) {
  const paths = usePaths();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 md:px-5">
      <span className="inline-flex size-7 items-center justify-center rounded-full border bg-card">
        #
      </span>
      {threadTitle ? (
        <>
          <Link
            to={paths.chat(chat.id)}
            className="shrink-0 text-title whitespace-nowrap hover:underline"
          >
            {chat.name}
          </Link>
          <Icon name="chevron-right" className="text-faint-foreground" />
          <h1 className="min-w-0 truncate text-body-sm text-muted-foreground">{threadTitle}</h1>
        </>
      ) : (
        <h1 className="text-title">{chat.name}</h1>
      )}
    </header>
  );
}

/**
 * 群聊的线程列表。
 * @param props.onSend 在这个群聊里开一个新线程
 */
export function GroupChatView({
  chat,
  threads,
  dir,
  now,
  candidates,
  onSend,
}: {
  chat: GroupChat;
  threads: readonly ThreadSummary[];
  dir: ConversationDirectory;
  now: number;
  candidates: readonly MentionCandidate[];
  onSend: (text: string) => void;
}) {
  const paths = usePaths();
  const mentions = new Set(candidates.map((c) => c.name));
  return (
    <div className="flex h-full flex-col">
      <ChatHeader chat={chat} />
      <ChatPane
        footer={<Composer placeholder={PLACEHOLDER} candidates={candidates} onSend={onSend} />}
      >
        {threads.length === 0 && (
          <p className="py-12 text-center text-body-sm text-muted-foreground">
            还没有消息。在下面写要做的事，@ 一个或几个 Bot 让它们来做。
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {threads.map(({ root, replies }) => {
            const a = root.author;
            const botId = a.kind === "bot" ? a.id : a.kind === "routine" ? a.botId : undefined;
            const repliers = [
              ...new Set(replies.flatMap((r) => (r.author.kind === "bot" ? [r.author.id] : []))),
            ];
            const running = replies.some((r) => r.run?.status === "running");
            const name = botId
              ? `${dir.bots.get(botId)?.name ?? "Bot"}${a.kind === "routine" ? ` 的例行任务「${dir.routines.get(a.id)?.name ?? ""}」` : ""}`
              : (dir.members.get(a.kind === "member" ? a.id : "")?.name ?? "成员");
            return (
              <li key={root.id}>
                <Link
                  to={paths.thread(chat.id, root.threadId)}
                  className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl p-3 hover:bg-accent"
                >
                  {botId ? <BotAvatar id={botId} size={28} /> : <MemberAvatar name={name} />}
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="truncate text-label-lg">{name}</span>
                    <span className="shrink-0 text-label-sm text-muted-foreground">
                      {formatTime(root.createdAt, now)}
                    </span>
                  </div>
                  <p className="col-start-2 truncate text-body-sm">
                    <InlineText text={firstText(root)} mentions={mentions} />
                  </p>
                  {replies.length > 0 && (
                    <div className="col-start-2 flex items-center gap-2 pt-1 text-label-sm text-muted-foreground">
                      <span className="flex -space-x-1">
                        {repliers.slice(0, 5).map((id) => (
                          <BotAvatar key={id} id={id} size={20} />
                        ))}
                      </span>
                      <span className="font-medium text-brand">{replies.length} 条回复</span>
                      {running ? (
                        <span className="flex items-center gap-1">
                          <WorkingDots /> 执行中
                        </span>
                      ) : (
                        <span>最后回复 {formatTime(replies.at(-1)!.createdAt, now)}</span>
                      )}
                    </div>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </ChatPane>
    </div>
  );
}

/**
 * 群聊里的一个线程。被 @ 的 Bot 在这里回复，能读到线程里它上次发言之后的新消息（PRD C-6）。
 * @param props.onSend 在这个线程里回复
 */
export function ThreadView({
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
  const title = messages[0] ? firstText(messages[0]).slice(0, 40) : "线程";
  return (
    <div className="flex h-full flex-col">
      <ChatHeader chat={chat} threadTitle={title} />
      <ChatPane
        footer={
          <Composer
            placeholder="回复，@ 一个 Bot 让它接着做"
            candidates={candidates}
            onSend={onSend}
          />
        }
      >
        <Conversation messages={messages} variant="group" dir={dir} now={now} onStop={onStop} />
      </ChatPane>
    </div>
  );
}
