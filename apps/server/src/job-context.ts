/**
 * 下发任务时 `job` 里由各条功能提供的字段：Bot 记忆（D1）、技能清单（D4）、连接工具（D5）、附件清单（D7）。
 * 每个字段由所属功能给出（技能、连接是它们 service 里的函数），这里只把它们拼起来。`app.ts` 把它交给 `runs`
 * （`createRuns` 的 `jobContext`），`runs.ts` 开始任务时调用一次；功能的模块不 import 这个文件。
 * 加一个字段：在 `@minibot/protocol` 的 `Job` 里加上，在所属功能里写取值函数，在这里加一行。
 */
import type { Job } from "@minibot/protocol";
import { jobAttachments } from "./attachments.ts";
import type { Db } from "#core/db/client.ts";
import type { ConnectionsService } from "#features/connections/connections.service.ts";
import type { SkillsService } from "#features/skills/skills.service.ts";

/** `jobContext` 给出的字段。 */
export type JobContext = Pick<Job, "botMemory" | "skills" | "mcpTools" | "attachments">;

/** 提供这些字段的功能：附件清单还按 `db` 查，技能清单和连接工具由各自的 service 给。 */
export type JobContextSources = {
  db: Db;
  skills: Pick<SkillsService, "jobSkills">;
  connections: Pick<ConnectionsService, "jobTools">;
};

/**
 * 取一次任务里由各条功能提供的字段。几个查询并行执行。
 * @param input `bot` 是被唤醒的 Bot（`memory` 是 server 上存的 Bot 记忆全文）；`triggerId` 是触发这次任务的那条消息
 * @throws 数据库出错时抛出，调用方按「server 出错了，未执行」处理
 */
export async function jobContext(
  sources: JobContextSources,
  input: { bot: { id: string; memory: string }; triggerId: string },
): Promise<JobContext> {
  const [skills, mcpTools, attachments] = await Promise.all([
    sources.skills.jobSkills(input.bot.id),
    sources.connections.jobTools(input.bot.id),
    jobAttachments(sources.db, input.triggerId),
  ]);
  return { botMemory: input.bot.memory, skills, mcpTools, attachments };
}
