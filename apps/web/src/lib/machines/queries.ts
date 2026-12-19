/** 机器的取法和改法（PRD N-1）。上下线由 `/ws` 的 `machine` 事件直接改缓存，见 `lib/live/events.ts`。 */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "#lib/api.ts";
import { botQueries } from "#lib/bots/queries.ts";
import { chatQueries } from "#lib/chats/queries.ts";

/** 机器这一类数据的查询，直接交给 `useQuery`。 */
export const machineQueries = {
  /** 机器列表，主机排第一。 */
  list: () =>
    queryOptions({ queryKey: ["machines"] as const, queryFn: () => api("GET /api/machines") }),
};

/** 给机器改名。成功后直接换掉列表里的这一台。 */
export function useRenameMachine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api("PATCH /api/machines/:id", { params: { id }, body: { name } }),
    onSuccess: (machine) =>
      client.setQueryData(machineQueries.list().queryKey, (machines) =>
        machines?.map((m) => (m.id === machine.id ? machine : m)),
      ),
  });
}

/** 移除机器。它上面的 Bot 和它们的对话一起被删，所以这两份列表也重新取。 */
export function useRemoveMachine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api("DELETE /api/machines/:id", { params: { id } }),
    onSuccess: (_, id) => {
      client.setQueryData(machineQueries.list().queryKey, (machines) =>
        machines?.filter((m) => m.id !== id),
      );
      void client.invalidateQueries({ queryKey: botQueries.list().queryKey });
      void client.invalidateQueries({ queryKey: chatQueries.list().queryKey });
    },
  });
}
