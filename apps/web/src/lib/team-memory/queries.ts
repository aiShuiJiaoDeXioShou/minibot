/** 团队记忆的取法（D6：网页上只读，由 Bot 用 `team_memory` 工具改）。 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "#lib/api.ts";

/** 团队记忆这一类数据的查询，直接交给 `useQuery`。 */
export const teamMemoryQueries = {
  /** 团队记忆的全文、大小和最后的修改者。 */
  memory: () =>
    queryOptions({ queryKey: ["memory"] as const, queryFn: () => api("GET /api/memory") }),
};
