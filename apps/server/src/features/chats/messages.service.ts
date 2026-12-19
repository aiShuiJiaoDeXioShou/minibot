/**
 * 消息这一层。现在只有一件事：server 替 Bot 在对话里发一条只有一段的消息，不唤醒任何 Bot。
 * 用到它的有：Bot 换机器的事件行（`bots.service.ts`）、填了凭证之后去连的结果（`connections.ts`）、
 * Bot 没执行时的说明（`runs.ts`）。写库在 `messages.repository.ts`，转成接口类型在 `messages.presenter.ts`。
 * 发消息并唤醒 Bot、取消息还在 `runs.ts`，迁进 `features/chats/` 时加在这里。
 */
import type { Message, Part } from "@minibot/protocol/api";
import type { Db, Executor } from "#core/db/client.ts";
import type { Events } from "#core/ws/events.ts";
import { presentMessage } from "./messages.presenter.ts";
import { insertMessage, type NewMessage } from "./messages.repository.ts";

/**
 * server 替 Bot 发的一条消息：发在哪个对话、替哪个 Bot、唯一的那一段。例行任务触发时带着它的触发标记 `fireId`。
 * 这样的消息没有任务（不是回复），作者是那个 Bot。
 */
export type BotNote = { chatId: string; botId: string; part: Part; fireId?: string | undefined };

// 替 Bot 发的消息在 `messages` 表里的一行：没有任务，作者是那个 Bot。
const values = (note: BotNote): NewMessage => ({
  channelId: note.chatId,
  authorKind: "bot",
  authorId: note.botId,
  fireId: note.fireId,
  parts: [note.part],
});

/** 消息这一层，见 `createMessagesService`。 */
export type MessagesService = ReturnType<typeof createMessagesService>;

/**
 * 创建消息这一层。一个 server 进程只建一个（`app.ts`）。
 * @param deps `events` 用来发 `message` 事件
 */
export function createMessagesService({ db, events }: { db: Db; events: Events }) {
  return {
    /**
     * 替 Bot 发一条只有一段的消息：写进 `messages` 表，再发 `message` 事件。
     * @returns 存好的消息
     * @throws 数据库出错时抛出，这时不发事件
     */
    async say(note: BotNote): Promise<Message> {
      const message = presentMessage(await insertMessage(db, values(note)));
      events.publish({ type: "message", message });
      return message;
    },

    /**
     * 和 `say` 一样写一条替 Bot 发的消息，但写在调用方开的事务 `tx` 里，和调用方的别的改动一起提交或回滚，所以这里不发事件：
     * 事务提交之后，调用方用 `publish` 发出返回的消息；事务回滚了就不发。
     * @returns 写好的消息（事务还没提交）
     */
    async write(tx: Executor, note: BotNote): Promise<Message> {
      return presentMessage(await insertMessage(tx, values(note)));
    },

    /** 发 `message` 事件，告诉网页有这条消息。`write` 写的消息在事务提交之后用它发。 */
    publish(message: Message): void {
      events.publish({ type: "message", message });
    },
  };
}
