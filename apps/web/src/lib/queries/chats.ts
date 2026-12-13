/**
 * 对话列表的取法和新建群聊（PRD C-1）。
 * shortcut: 对话里的消息（分页取、发送、停止任务）还没有，由接上「对话」的任务加在这个文件里。
 */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 对话列表：每个 Bot 自己的对话和全部群聊。 */
export const chatsQuery = queryOptions({
  queryKey: keys.chats,
  queryFn: () => api("GET /api/chats"),
});

/** 新建群聊。成功后把它加进列表。 */
export function useCreateChat() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api("POST /api/chats", { body: { name } }),
    onSuccess: (chat) =>
      client.setQueryData(chatsQuery.queryKey, (chats) =>
        chats && !chats.some((c) => c.id === chat.id) ? [...chats, chat] : chats,
      ),
  });
}
