/** 标记已读（D3）。未读状态本身在对话列表里（`chats.ts`），`read` 事件怎么改缓存在 `lib/reads.ts`。 */
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";

/**
 * 把一条对话读到某条消息。成功后对话列表的变化从 `/ws` 的 `read` 事件来，这里不改缓存；
 * 调用方在发请求时先把本地的未读标记消掉（`use-read-tracking.ts`）。
 */
export function useMarkRead() {
  return useMutation({
    mutationFn: ({ chatId, messageId }: { chatId: string; messageId: string }) =>
      api("POST /api/chats/:id/read", { params: { id: chatId }, body: { messageId } }),
  });
}
