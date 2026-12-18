/**
 * 对话的取法和改法（PRD C-1 ～ C-5）：对话列表、新建和删除群聊，以及对话里的消息——分页取、发送、停止任务。
 * 消息缓存的结构见 `lib/messages.ts`；执行中的回复由 `/ws` 的事件往缓存里追加（`lib/events.ts`）。
 */
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import type { SendMessageBody } from "@minibot/protocol/api";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";
import { insertMessage, olderCursor } from "@/lib/messages.ts";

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

/**
 * 一个对话里的消息，分页：第一页是最新的 50 条，`fetchNextPage` 往前取更早的一页。
 * 数据由 `/ws` 的事件保持最新，不用定时重取；断线重连后整份重取（`refreshAfterConnect`），已经翻过的页一起重取。
 */
export const messagesQuery = (chatId: string) =>
  infiniteQueryOptions({
    queryKey: keys.messages(chatId),
    queryFn: ({ pageParam }) =>
      api("GET /api/chats/:id/messages", {
        params: { id: chatId },
        query: pageParam === undefined ? {} : { before: pageParam },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: olderCursor,
    // 切回一个看过的对话时不重取：事件一直在改它，重取只会把翻过的页全部再取一遍。
    staleTime: Infinity,
  });

/**
 * 在一个对话里发一条消息。成功后直接把这条消息加进缓存；同一条消息随后还会从 `/ws` 来一次，按 id 去重。
 * 失败时抛 `ApiFailure`，原因由调用方显示在输入框旁边。
 */
export function useSendMessage(chatId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SendMessageBody) =>
      api("POST /api/chats/:id/messages", { params: { id: chatId }, body }),
    onSuccess: (message) =>
      client.setQueryData(
        messagesQuery(chatId).queryKey,
        (data) => data && insertMessage(data, message),
      ),
  });
}

/** 停止一次任务。任务的新状态和被打断的工具调用从 `/ws` 来，这里不改缓存。 */
export function useStopRun() {
  return useMutation({
    mutationFn: (runId: string) => api("POST /api/runs/:id/stop", { params: { id: runId } }),
  });
}

/** 删除一个群聊会一起删掉什么（消息条数、发到这里的例行任务），确认弹窗打开时取；每次打开都重新取。 */
export const chatImpactQuery = (chatId: string) =>
  queryOptions({
    queryKey: keys.chatImpact(chatId),
    queryFn: () => api("GET /api/chats/:id/impact", { params: { id: chatId } }),
    staleTime: 0,
    gcTime: 0,
  });

/**
 * 删除一个群聊。成功后从对话列表里拿掉它、丢掉它的消息；被删掉的例行任务所在的 Bot 的列表由 `changed: routines` 重取。
 * 跳转由调用方做。
 */
export function useDeleteChat() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (chatId: string) => api("DELETE /api/chats/:id", { params: { id: chatId } }),
    onSuccess: (_, chatId) => {
      client.setQueryData(chatsQuery.queryKey, (chats) => chats?.filter((c) => c.id !== chatId));
      client.removeQueries({ queryKey: keys.messages(chatId) });
    },
  });
}
