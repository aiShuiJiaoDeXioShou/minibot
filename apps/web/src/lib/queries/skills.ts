/** 技能的取法（D4，只读）：列表、一条的详情、一个文件的内容。`changed: skills` 作废 `keys.skills`，三种一起重新取。 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 全部技能。 */
export const skillsQuery = queryOptions({
  queryKey: keys.skills,
  queryFn: () => api("GET /api/skills"),
});

/** 一条技能的详情：frontmatter 原文和 `SKILL.md` 的正文。 */
export const skillQuery = (id: string) =>
  queryOptions({
    queryKey: keys.skill(id),
    queryFn: () => api("GET /api/skills/:id", { params: { id } }),
  });

/** 技能里一个文件的内容，点开那一行时才取。 */
export const skillFileQuery = (id: string, path: string) =>
  queryOptions({
    queryKey: keys.skillFile(id, path),
    queryFn: () => api("GET /api/skills/:id/file", { params: { id }, query: { path } }),
  });
