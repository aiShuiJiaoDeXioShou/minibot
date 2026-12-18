/** 标记已读（D3）。未读状态本身在对话列表里（`chats.ts`），`read` 事件怎么改缓存在 `lib/reads.ts`。 */
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";

/**
 * 把一条对话读到某条消息。成功后对话列表的变化从 `/ws` 的 `read` 事件来，这里不改缓存。
 * shortcut: D3 在对话页滚动到底部时调用它。
 */
export function useMarkRead() {
  return useMutation({
    mutationFn: ({ chatId, messageId }: { chatId: string; messageId: string }) =>
      api("POST /api/chats/:id/read", { params: { id: chatId }, body: { messageId } }),
  });
}
