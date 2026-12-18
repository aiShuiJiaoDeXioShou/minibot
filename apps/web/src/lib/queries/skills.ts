/** 技能的取法（D4，只读）。 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 全部技能。 */
export const skillsQuery = queryOptions({
  queryKey: keys.skills,
  queryFn: () => api("GET /api/skills"),
});

// shortcut: D4 加上一条技能的详情（`keys.skill`）和单个文件的内容（`keys.skillFile`）。
