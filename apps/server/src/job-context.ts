/**
 * 下发任务时 `job` 里由各条功能提供的字段：Bot 记忆（D1）、技能清单（D4）、连接工具（D5）、附件清单（D7）。
 * 每个字段由所属功能的模块里的一个函数给出，这里只把它们拼起来。`app.ts` 把它交给 `runs`（`createRuns` 的 `jobContext`），
 * `runs.ts` 开始任务时调用一次；功能的模块不 import 这个文件。
 * 加一个字段：在 `@minibot/protocol` 的 `Job` 里加上，在所属功能的模块里写取值函数，在这里加一行。
 */
import type { Job } from "@minibot/protocol";
import { jobAttachments } from "./attachments.ts";
import { jobMcpTools } from "./connections.ts";
import type { Db } from "#core/db/client.ts";
import { jobSkills } from "./skills.ts";

/** `jobContext` 给出的字段。 */
export type JobContext = Pick<Job, "botMemory" | "skills" | "mcpTools" | "attachments">;

/**
 * 取一次任务里由各条功能提供的字段。几个查询并行执行。
 * @param input `bot` 是被唤醒的 Bot（`memory` 是 server 上存的 Bot 记忆全文）；`triggerId` 是触发这次任务的那条消息
 * @throws 数据库出错时抛出，调用方按「server 出错了，未执行」处理
 */
export async function jobContext(
  db: Db,
  input: { bot: { id: string; memory: string }; triggerId: string },
): Promise<JobContext> {
  const [skills, mcpTools, attachments] = await Promise.all([
    jobSkills(db, input.bot.id),
    jobMcpTools(db, input.bot.id),
    jobAttachments(db, input.triggerId),
  ]);
  return { botMemory: input.bot.memory, skills, mcpTools, attachments };
}
