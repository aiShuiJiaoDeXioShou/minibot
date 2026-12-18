/**
 * 附件（D7）：发消息时把上传好的文件挂到消息上、取消息时带出附件、任务下发时的附件清单。
 * 上传和 runner 下载附件的接口在 `api/uploads.ts`，文件的存取在 `files.ts`。
 */
import type { JobAttachment } from "@minibot/protocol";
import type { Db } from "./db.ts";

/**
 * 触发这次任务的那条消息里的附件，放进 `job.attachments`，按附上的顺序。
 * @param messageId 触发任务的那条消息
 */
export async function jobAttachments(_db: Db, _messageId: string): Promise<JobAttachment[]> {
  // shortcut: D7 从 `message_attachments` 表里查出来。
  return [];
}
