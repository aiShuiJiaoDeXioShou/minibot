/** 机器的取法和改法（PRD N-1）。上下线由 `/ws` 的 `machine` 事件直接改缓存，见 `lib/events.ts`。 */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 机器列表，主机排第一。 */
export const machinesQuery = queryOptions({
  queryKey: keys.machines,
  queryFn: () => api("GET /api/machines"),
});

/** 给机器改名。成功后直接换掉列表里的这一台。 */
export function useRenameMachine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api("PATCH /api/machines/:id", { params: { id }, body: { name } }),
    onSuccess: (machine) =>
      client.setQueryData(machinesQuery.queryKey, (machines) =>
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
      client.setQueryData(machinesQuery.queryKey, (machines) =>
        machines?.filter((m) => m.id !== id),
      );
      void client.invalidateQueries({ queryKey: keys.bots });
      void client.invalidateQueries({ queryKey: keys.chats });
    },
  });
}
