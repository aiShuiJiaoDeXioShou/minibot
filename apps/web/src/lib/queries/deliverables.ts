/**
 * 成果的取法和删除（D2），文件占用，按文字预览时文件的内容。下载和预览的地址在 `lib/files.ts`。
 * 成果有变化时 server 发 `changed: deliverables`，`lib/events.ts` 作废 `keys.deliverables` 下面的全部缓存（全团队的、每个 Bot 的、文件占用）。
 */
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { fetchFileText } from "@/lib/files.ts";
import { keys } from "@/lib/keys.ts";

/** 看板一次取几份成果（PRD F-5）。 */
const BOARD_PAGE = 50;

/** 全团队的成果，最新的在前，一页 `BOARD_PAGE` 份；一页不满就是取完了。 */
export const deliverablesQuery = infiniteQueryOptions({
  queryKey: keys.deliverables,
  queryFn: ({ pageParam }) =>
    api("GET /api/deliverables", {
      query: { limit: BOARD_PAGE, ...(pageParam !== undefined && { before: pageParam }) },
    }),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last) => (last.length < BOARD_PAGE ? undefined : last.at(-1)?.id),
});

/** 一个 Bot 的成果，最新的在前，全部。 */
export const botDeliverablesQuery = (botId: string) =>
  queryOptions({
    queryKey: keys.botDeliverables(botId),
    queryFn: () => api("GET /api/bots/:id/deliverables", { params: { id: botId } }),
  });

/** server 上的文件一共占多大。 */
export const fileUsageQuery = queryOptions({
  queryKey: keys.fileUsage,
  queryFn: () => api("GET /api/files/usage"),
});

/** 按文字预览的文件内容。内容不会变，取过一次就不再重取。 */
export const fileTextQuery = (fileId: string) =>
  queryOptions({
    queryKey: keys.fileText(fileId),
    queryFn: () => fetchFileText(fileId),
    staleTime: Infinity,
  });

/** 删除一份成果。成功后重新取成果的列表（对话里的卡片由 `part` 事件改成已删除）。 */
export function useDeleteDeliverable() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api("DELETE /api/deliverables/:id", { params: { id } }),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.deliverables }),
  });
}
