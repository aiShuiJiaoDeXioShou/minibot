/** 连接的取法（D5，只读）和成员填凭证（连接上唯一的写操作）。 */
import { queryOptions, useMutation } from "@tanstack/react-query";
import { api } from "#lib/api.ts";

/** 连接这一类数据的查询，直接交给 `useQuery`。 */
export const connectionQueries = {
  /** 全部连接，不带凭证的值。 */
  list: () =>
    queryOptions({
      queryKey: ["connections"] as const,
      queryFn: () => api("GET /api/connections"),
    }),
};

/**
 * 填一条凭证。成功后不用改缓存：server 随即发 `part`（卡片变成已填写）和 `changed: connections`，
 * 连的结果之后以一条新消息出现在对话里。值只放在请求体里，不进任何缓存。
 */
export function useFillSecret() {
  return useMutation({
    mutationFn: ({
      connectionId,
      name,
      value,
    }: {
      connectionId: string;
      name: string;
      value: string;
    }) =>
      api("PUT /api/connections/:id/secrets/:name", {
        params: { id: connectionId, name },
        body: { value },
      }),
  });
}
