/** 看板「概况」的取法（D6）。哪些事件之后重新取由 `lib/events.ts` 处理。 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 每个 Bot 一行的概况。 */
export const overviewQuery = queryOptions({
  queryKey: keys.overview,
  queryFn: () => api("GET /api/overview"),
});
