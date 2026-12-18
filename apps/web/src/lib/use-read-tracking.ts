/**
 * 打开着的对话什么时候算读过（D3，PRD C-13）：未读、消息区滚动在底部、标签页可见时，把它读到最后一条消息。
 * 不在底部时来了新消息不算读过，滚到底才算；标签页不可见时不算，回到前台并且在底部时再算。
 *
 * 「是否在底部」由 `ChatPane` 报上来（`reportAtBottom`）。同一时刻只有一个对话的消息区，所以用一个模块级的值，
 * 不用一层层传 props；新打开的消息区一开始在底部。判断本身是 `reads.ts` 的 `shouldMarkRead`。
 */
import type { Message } from "@minibot/protocol/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { keys } from "@/lib/keys.ts";
import { chatsQuery } from "@/lib/queries/chats.ts";
import { useMarkRead } from "@/lib/queries/reads.ts";
import { clearUnread, readMark, shouldMarkRead } from "@/lib/reads.ts";

let atBottom = true;
const bottomListeners = new Set<() => void>();

/** 消息区报告自己是不是滚动在底部。值没变时什么都不做。 */
export function reportAtBottom(value: boolean): void {
  if (value === atBottom) return;
  atBottom = value;
  for (const listener of bottomListeners) listener();
}

function subscribeBottom(listener: () => void) {
  bottomListeners.add(listener);
  return () => bottomListeners.delete(listener);
}

function subscribeVisibility(listener: () => void) {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

/** 标签页现在是不是可见。 */
function useVisible(): boolean {
  return useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "visible");
}

/**
 * 对话页用它：条件满足时标记已读。请求发出时先在本地消掉未读标记；请求失败时重新取对话列表，下次条件满足时再试。
 * @param messages 已经取到的消息，从早到晚
 */
export function useMarkReadWhenSeen(chatId: string, messages: readonly Message[]): void {
  const client = useQueryClient();
  const chats = useQuery(chatsQuery);
  const bottom = useSyncExternalStore(subscribeBottom, () => atBottom);
  const visible = useVisible();
  const markRead = useMarkRead();
  const { mutate } = markRead;
  const sent = useRef<string>(undefined);
  const unread = chats.data?.find((c) => c.id === chatId)?.unread ?? false;
  const last = messages.at(-1);
  // 标记里带上对话 id：同一个组件换了对话时不会把上一个对话的标记当成已经发过。
  const mark = last && `${chatId}|${readMark(last)}`;
  const lastId = last?.id;

  useEffect(() => {
    if (!lastId || !shouldMarkRead({ unread, atBottom: bottom, visible, mark, sent: sent.current }))
      return;
    sent.current = mark;
    clearUnread(client, chatId);
    mutate(
      { chatId, messageId: lastId },
      {
        onError: () => {
          sent.current = undefined;
          void client.invalidateQueries({ queryKey: keys.chats });
        },
      },
    );
  }, [client, mutate, chatId, lastId, mark, unread, bottom, visible]);
}
