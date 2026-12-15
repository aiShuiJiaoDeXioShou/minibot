/**
 * 例行任务的目标对话怎么显示、立即触发后跳到哪里。不依赖 React，例行任务页和测试共用。
 * 目标对话只有两种：这个 Bot 自己的对话，或者某个群聊；群聊被删掉后例行任务可能还指着它。
 */
import type { Bot, Chat, Routine } from "@minibot/protocol/api";

/** 例行任务发到哪里：`own` 是这个 Bot 自己的对话，`group` 是群聊，`gone` 是对话列表里已经没有它了。 */
export type RoutineTarget =
  | { kind: "own" }
  | { kind: "group"; chatId: string; name: string }
  | { kind: "gone" };

/**
 * 找出例行任务的目标对话。
 * @param chats 对话列表；还没取到时给 `undefined`，这时群聊一律算 `gone`
 */
export function routineTarget(
  routine: Pick<Routine, "chatId">,
  bot: Pick<Bot, "chatId">,
  chats: readonly Chat[] | undefined,
): RoutineTarget {
  if (routine.chatId === bot.chatId) return { kind: "own" };
  const chat = chats?.find((c) => c.id === routine.chatId);
  return chat?.kind === "group"
    ? { kind: "group", chatId: chat.id, name: chat.name }
    : { kind: "gone" };
}

/** 卡片上「发到」后面的文字。 */
export function routineTargetText(target: RoutineTarget): string {
  if (target.kind === "own") return "自己的对话";
  if (target.kind === "group") return `群聊 # ${target.name}`;
  return "已删除的对话";
}
