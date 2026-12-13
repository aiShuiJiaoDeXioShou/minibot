/** 团队记忆的取法和保存（PRD K-1）。 */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 团队记忆的全文。 */
export const memoryQuery = queryOptions({
  queryKey: keys.memory,
  queryFn: () => api("GET /api/memory"),
});

/** 整份覆盖团队记忆。成功后缓存换成 server 存下的那一份。 */
export function useSaveMemory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api("PUT /api/memory", { body: { text } }),
    onSuccess: (memory) => client.setQueryData(memoryQuery.queryKey, memory),
  });
}
