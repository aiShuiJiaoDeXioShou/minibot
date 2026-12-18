/** 连接的取法（D5，只读）和成员填凭证（连接上唯一的写操作）。 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 全部连接，不带凭证的值。 */
export const connectionsQuery = queryOptions({
  queryKey: keys.connections,
  queryFn: () => api("GET /api/connections"),
});

// shortcut: D5 加上填凭证（`useFillSecret`，`PUT /api/connections/:id/secrets/:name`）。
