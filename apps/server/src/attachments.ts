/**
 * 附件（D7）：上传时清洗文件名；发消息时校验并把上传好的文件挂到消息上；取消息时带出附件；
 * 任务下发和插话时的附件清单，以及每次任务能下载哪些附件。
 * 上传和 runner 下载附件的接口在 `api/uploads.ts`，文件内容的存取在 `files.ts`，发消息的校验入口在 `api/messages.ts`，
 * 存消息、下发任务在 `runs.ts`。
 *
 * - 类型不信浏览器声明的，由 `files.ts` 存的时候按内容和文件名判断；HTML 和 SVG 这类能带脚本的内容不会按页面直接返回。
 * - 附件只能用一次、只能用自己上传的、不能是成果的文件。`message_attachments.file_id` 有唯一约束，
 *   两条消息同时用同一个文件时后到的那条插入失败，由接口转成 409。
 * - 上传了却一直没发出去的文件不被任何表引用，由 `files.ts` 的 `sweepOrphans` 清掉；定期调用它的地方传
 *   `Date.now() - UPLOAD_TTL_MS` 作为 `before`，这里不另起定时器。
 * - 一次任务能下载哪些附件记在内存里（`grantAttachments`），按 hub 分开存，任务结束时由 hub 的 `onJobEnd` 删掉。
 *   不按数据库推算：库里查不出「这次任务是哪条消息触发的、中途插进来哪几条」。server 重启后执行中的任务都作废，记录丢了也没关系。
 */
import type { JobAttachment } from "@minibot/protocol";
import { ATTACHMENTS_MAX, FILE_MAX_BYTES } from "@minibot/protocol";
import type { FileRef } from "@minibot/protocol/api";
import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "#core/db/client.ts";
import { type FileStore, fileRef } from "./files.ts";
import type { Hub } from "#core/hub/hub.ts";
import { deliverables, files, messageAttachments } from "#core/db/schema/index.ts";

/** 文件名最多几个字符（和 `RawApi` 里 `X-File-Name` 的约定一致）。 */
export const FILE_NAME_MAX = 255;

/** 上传了多久还没用在消息里就删掉。 */
export const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

// 控制字符、换行，以及会把显示顺序倒过来的 Unicode 方向控制字符（让 `gpj.exe` 显示成 `exe.jpg` 之类）。
// oxlint-disable-next-line no-control-regex -- 这里就是要匹配并去掉控制字符
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * 清洗成员给的文件名：路径分隔符换成 `_`，去掉控制字符和方向控制字符，去掉首尾空白，`.`、`..` 换成 `_`，
 * 超过 `FILE_NAME_MAX` 个字符时截掉主名的末尾、保留扩展名（16 个字符以内的才算扩展名）。
 * @returns 清洗后什么都不剩时返回 `undefined`
 */
export function cleanFileName(raw: string): string | undefined {
  let name = raw.replace(UNSAFE_CHARS, "").replace(/[/\\]/g, "_").trim();
  if (name === "") return undefined;
  if (/^\.+$/.test(name)) name = "_";
  const chars = [...name];
  if (chars.length <= FILE_NAME_MAX) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : [];
  return [...chars.slice(0, FILE_NAME_MAX - ext.length), ...ext].join("");
}

/**
 * 校验发消息时带的附件 id。
 * @param raw 请求体里 `attachments` 的原值，可以没有
 * @returns 去重前原样顺序的 id；没有附件时是空数组
 * @throws `AttachmentError`：不是字符串数组、超过 `ATTACHMENTS_MAX` 个、有重复、文件不存在、不是这个成员上传的、
 *   已经用在别的消息里、是成果的文件
 */
export async function checkAttachments(db: Db, raw: unknown, memberId: string): Promise<string[]> {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || !raw.every((id) => typeof id === "string" && id.length <= 100))
    throw new AttachmentError(400, "附件要是文件 id 的列表");
  const ids = raw as string[];
  if (ids.length > ATTACHMENTS_MAX)
    throw new AttachmentError(400, `一条消息最多带 ${ATTACHMENTS_MAX} 个附件`);
  if (new Set(ids).size !== ids.length) throw new AttachmentError(400, "附件里有重复的文件");
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: files.id, name: files.name, uploadedBy: files.uploadedBy })
    .from(files)
    .where(inArray(files.id, ids));
  const used = await db
    .select({ fileId: messageAttachments.fileId })
    .from(messageAttachments)
    .where(inArray(messageAttachments.fileId, ids));
  const delivered = await db
    .select({ fileId: deliverables.fileId })
    .from(deliverables)
    .where(inArray(deliverables.fileId, ids));
  for (const id of ids) {
    const row = rows.find((candidate) => candidate.id === id);
    // 别人上传的和不存在的一样说：附件 id 只有上传的人自己知道。
    if (!row || row.uploadedBy !== memberId || delivered.some((d) => d.fileId === id))
      throw new AttachmentError(400, "附件不存在或已过期，请重新上传");
    if (used.some((u) => u.fileId === id))
      throw new AttachmentError(409, `附件「${row.name}」已经发过了，请重新上传`);
  }
  return ids;
}

/** 附件校验不通过。`status` 是接口该回的状态码，`message` 是可以直接显示的一句话。 */
export class AttachmentError extends Error {
  status: 400 | 409;
  constructor(status: 400 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * 把附件挂到一条消息上，按给的顺序。在存这条消息的同一个事务里调用。
 * @throws 文件已经被别的消息用了时数据库报唯一约束的错（`23505`），调用方回滚整条消息
 */
export async function attach(
  tx: Pick<Db, "insert">,
  messageId: string,
  fileIds: readonly string[],
): Promise<void> {
  if (fileIds.length === 0) return;
  await tx
    .insert(messageAttachments)
    .values(fileIds.map((fileId, position) => ({ messageId, fileId, position })));
}

/**
 * 一批消息各自的附件，按附上的顺序。
 * @returns 没有附件的消息不在里面
 */
export async function attachmentsOf(
  db: Db,
  messageIds: readonly string[],
): Promise<Map<string, FileRef[]>> {
  const found = new Map<string, FileRef[]>();
  if (messageIds.length === 0) return found;
  const rows = await db
    .select({ messageId: messageAttachments.messageId, file: files })
    .from(messageAttachments)
    .innerJoin(files, eq(files.id, messageAttachments.fileId))
    .where(inArray(messageAttachments.messageId, [...new Set(messageIds)]))
    .orderBy(asc(messageAttachments.position));
  for (const { messageId, file } of rows) {
    const list = found.get(messageId) ?? [];
    list.push(fileRef(file));
    found.set(messageId, list);
  }
  return found;
}

/**
 * 触发这次任务的那条消息里的附件，放进 `job.attachments`，按附上的顺序。
 * @param messageId 触发任务的那条消息
 */
export async function jobAttachments(db: Db, messageId: string): Promise<JobAttachment[]> {
  const list = (await attachmentsOf(db, [messageId])).get(messageId) ?? [];
  return list.map(({ id, name, size, mime }) => ({ id, messageId, name, size, mime }));
}

/**
 * 背景里一条带附件的消息怎么写附件（PRD C-6、C-12）：只写文件名，说明没有下载。
 * @returns 没有附件时是空字符串
 */
export function attachmentNote(attached: readonly Pick<FileRef, "name">[]): string {
  if (attached.length === 0) return "";
  const names = attached.map((file) => `「${file.name}」`).join("、");
  return `（附了 ${attached.length} 个文件：${names}。这些只是背景，文件没有下载到机器上；需要的话请成员重新发给你）`;
}

/**
 * 存下一个成员上传的附件。类型由 `files.ts` 按内容和文件名定，不信浏览器声明的。
 * @param name 已经用 `cleanFileName` 清洗过的文件名
 * @returns 存好的文件
 * @throws 超过 `FILE_MAX_BYTES` 时抛 `FileTooLargeError`（什么都不留下）；读请求体、写磁盘、数据库出错时原样抛出
 */
export async function saveUpload(
  store: FileStore,
  input: { name: string; body: ReadableStream<Uint8Array>; memberId: string },
): Promise<FileRef> {
  const row = await store.save({
    name: input.name,
    body: input.body,
    max: FILE_MAX_BYTES,
    uploadedBy: input.memberId,
  });
  return fileRef(row);
}

// 每个 hub 一张表：任务 id → 这次任务能下载的附件 id。
const grantsByHub = new WeakMap<Hub, Map<string, Set<string>>>();

function grantsOf(hub: Hub): Map<string, Set<string>> {
  let grants = grantsByHub.get(hub);
  if (!grants) {
    const created = new Map<string, Set<string>>();
    hub.listen({ onJobEnd: (job) => created.delete(job.id) });
    grantsByHub.set(hub, created);
    grants = created;
  }
  return grants;
}

/**
 * 记下一次任务可以下载这些附件：开始任务时是 `job.attachments`，插话时是插话带来的。在把 `job` 或 `steer` 发给 runner 之前调用，
 * 不然 runner 来下载时可能还没记上。任务结束时自动忘掉。
 */
export function grantAttachments(hub: Hub, jobId: string, list: readonly JobAttachment[]): void {
  if (list.length === 0) return;
  const grants = grantsOf(hub);
  const ids = grants.get(jobId) ?? new Set<string>();
  for (const { id } of list) ids.add(id);
  grants.set(jobId, ids);
}

/** 这次任务能不能下载这个附件（`grantAttachments` 记过）。 */
export function mayDownload(hub: Hub, jobId: string, fileId: string): boolean {
  return grantsByHub.get(hub)?.get(jobId)?.has(fileId) ?? false;
}
