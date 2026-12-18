/**
 * 技能（D4）：`skill` 工具的管理动作（`install`、`list`、`remove`、`move`）在 server 这边的处理函数、按 Agent Skills 的规则校验、
 * 任务下发时这个 Bot 能用的技能清单。存在 `skills`、`skill_files` 两张表里；接口在 `api/skills.ts`。
 */
import type { JobSkill } from "@minibot/protocol";
import type { Db } from "./db.ts";

/**
 * 这个 Bot 能用的全部技能的名称和说明，放进 `job.skills`：团队共享的加它自己的，同名时只留它自己的。
 * @param botId 被唤醒的 Bot
 */
export async function jobSkills(_db: Db, _botId: string): Promise<JobSkill[]> {
  // shortcut: D4 从 `skills` 表里查出来。
  return [];
}
