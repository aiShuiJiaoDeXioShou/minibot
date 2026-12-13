/**
 * Bot 页的「对话」标签（PRD C-1 ~ C-8）。只接收数据和回调，不取数据：正式页面和设计稿（`/design`）共用它。
 * 在这里发的消息都是给这个 Bot 的，不用 @。它执行时再发一条等于插话。
 * 和 GrokBot 一样是一条连续的长对话，没有「新话题」；上下文怎么带由 server 决定。
 */
import { ChatPane } from "@/components/chat/chat-pane.tsx";
import { Composer } from "@/components/chat/composer.tsx";
import { Conversation, type ConversationDirectory } from "@/components/chat/conversation.tsx";
import { EmptyState } from "@/components/layout.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { Bot, Machine, Message } from "@minibot/protocol/api";

const SUGGESTIONS = ["这台机器现在什么情况", "磁盘为什么满了", "以后每个工作日 9 点巡检一次"];

/**
 * @param props.running 这个 Bot 此刻有没有任务在执行，决定输入框的提示
 * @param props.onSend 发一条消息
 * @param props.onStop 停止一次任务
 */
export function BotChatView({
  bot,
  machine,
  running,
  messages,
  dir,
  now,
  onSend,
  onStop,
}: {
  bot: Bot;
  machine: Machine;
  running: boolean;
  messages: readonly Message[];
  dir: ConversationDirectory;
  now: number;
  onSend: (text: string) => void;
  onStop: (runId: string) => void;
}) {
  const footer = (
    <div className="flex flex-col gap-2">
      {!machine.online && (
        <p className="text-center text-label-sm text-muted-foreground">
          {machine.name} 离线，发的消息它暂时收不到，会直接回复「机器离线」。
        </p>
      )}
      <Composer
        placeholder={running ? "再发一条等于插话" : "直接说要它做什么，不用 @"}
        onSend={onSend}
      />
    </div>
  );
  return (
    <ChatPane footer={footer}>
      {messages.length === 0 ? (
        <EmptyState
          botId={bot.id}
          mood={machine.online ? "idle" : "offline"}
          title={`跟 ${bot.name} 说点什么`}
        >
          它住在 {machine.name} 上，能直接在这台机器上执行命令、看日志、改配置。
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((text) => (
              <Button key={text} variant="outline" size="sm" onClick={() => onSend(text)}>
                {text}
              </Button>
            ))}
          </div>
        </EmptyState>
      ) : (
        <Conversation messages={messages} variant="bot" dir={dir} now={now} onStop={onStop} />
      )}
    </ChatPane>
  );
}
