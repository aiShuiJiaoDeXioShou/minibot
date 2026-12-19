/**
 * 对话的消息区现在是不是滚动在底部（D3）：由 `ChatPane` 报上来，标记已读（`use-read-tracking.ts`）读它，在底部才算读过。
 * 同一时刻只有一个对话的消息区，所以用一个模块级的值，不用一层层传 props；新打开的消息区一开始在底部。
 * 只记这一个值，不发请求、不碰缓存，组件可以直接引用。
 */
import { useSyncExternalStore } from "react";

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

/** 消息区现在是不是在底部，变化时重新渲染。 */
export function useAtBottom(): boolean {
  return useSyncExternalStore(subscribeBottom, () => atBottom);
}
