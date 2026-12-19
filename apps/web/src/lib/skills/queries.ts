/** 技能的取法（D4，只读）：列表、一条的详情、一个文件的内容。`changed: skills` 作废 `skillQueries.all()`，三种一起重新取。 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "#lib/api.ts";

/** 技能这一类数据的查询。`all` 只有键：列表就存在这个键下，详情和文件内容的键以它开头。其余的直接交给 `useQuery`。 */
export const skillQueries = {
  all: () => ["skills"] as const,
  /** 全部技能。 */
  list: () => queryOptions({ queryKey: skillQueries.all(), queryFn: () => api("GET /api/skills") }),
  /** 一条技能的详情：frontmatter 原文和 `SKILL.md` 的正文。 */
  detail: (id: string) =>
    queryOptions({
      queryKey: [...skillQueries.all(), id] as const,
      queryFn: () => api("GET /api/skills/:id", { params: { id } }),
    }),
  /** 技能里一个文件的内容，点开那一行时才取。 */
  file: (id: string, path: string) =>
    queryOptions({
      queryKey: [...skillQueries.all(), id, "file", path] as const,
      queryFn: () => api("GET /api/skills/:id/file", { params: { id }, query: { path } }),
    }),
};
