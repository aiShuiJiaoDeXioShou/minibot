/** 成果的取法和删除（D2）。下载和预览的地址在 `lib/files.ts`。 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 全团队的成果，最新的在前。 */
export const deliverablesQuery = queryOptions({
  queryKey: keys.deliverables,
  queryFn: () => api("GET /api/deliverables"),
});

/** 一个 Bot 的成果，最新的在前。 */
export const botDeliverablesQuery = (botId: string) =>
  queryOptions({
    queryKey: keys.botDeliverables(botId),
    queryFn: () => api("GET /api/bots/:id/deliverables", { params: { id: botId } }),
  });

// shortcut: D2 加上删除（`useDeleteDeliverable`，`DELETE /api/deliverables/:id`）。
