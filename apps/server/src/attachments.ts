/**
 * 附件（D7）：上传时清洗文件名、按内容判断类型；发消息时校验并把上传好的文件挂到消息上；取消息时带出附件；
 * 任务下发时的附件清单；定期清掉上传了却一直没发出去的文件。
 * 上传和 runner 下载附件的接口在 `api/uploads.ts`，文件内容的存取在 `files.ts`，发消息的校验入口在 `api/messages.ts`。
 *
 * - 类型不信浏览器声明的：先看内容开头的几个字节（PNG、JPEG、GIF、WebP、PDF、ZIP、gzip），认不出时按扩展名，
 *   扩展名也认不出时看内容能不能按 UTF-8 读，能读是 `text/plain`，否则 `application/octet-stream`。
 *   HTML、SVG 一律存成 `text/plain`：预览接口和网页同源，按原类型返回会让里面的脚本在网页里执行。
 * - 附件只能用一次、只能用自己上传的、不能是成果的文件。`message_attachments.file_id` 有唯一约束，
 *   两条消息同时用同一个文件时后到的那条插入失败，由接口转成 409。
 */
import type { JobAttachment } from "@minibot/protocol";
import { ATTACHMENTS_MAX } from "@minibot/protocol";
import type { FileRef } from "@minibot/protocol/api";
import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "./db.ts";
import { type FileStore, fileRef } from "./files.ts";
import { deliverables, files, messageAttachments } from "./schema.ts";

/** 文件名最多几个字符（和 `RawApi` 里 `X-File-Name` 的约定一致）。 */
export const FILE_NAME_MAX = 255;

/** 上传了多久还没用在消息里就删掉。 */
export const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

/** 多久清一次没人引用的文件。 */
const SWEEP_EVERY_MS = 60 * 60 * 1000;

// 控制字符、换行，以及会把显示顺序倒过来的 Unicode 方向控制字符（让 `gpj.exe` 显示成 `exe.jpg` 之类）。
// biome-ignore lint: 这里就是要匹配控制字符
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/**
 * 清洗成员给的文件名：路径分隔符换成 `_`，去掉控制字符和方向控制字符，去掉首尾空白，`.`、`..` 换成 `_`，
 * 超过 `FILE_NAME_MAX` 个字符时从主名中间截掉、保留扩展名。
 * @returns 清洗后什么都不剩时返回 `undefined`
 */
export function cleanFileName(raw: string): string | undefined {
  let name = raw.replace(UNSAFE_CHARS, "").replace(/[/\\]/g, "_").trim();
  if (name === "") return undefined;
  if (/^\.+$/.test(name)) name = "_";
  const chars = [...name];
  if (chars.length <= FILE_NAME_MAX) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 16 ? [...name.slice(dot)] : [];
  return [...chars.slice(0, FILE_NAME_MAX - ext.length), ...ext].join("");
}

const startsWith = (head: Uint8Array, bytes: number[], at = 0) =>
  bytes.every((byte, i) => head[at + i] === byte);

// 按开头的字节认出的类型。
function sniff(head: Uint8Array): string | undefined {
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(head, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(head, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8))
    return "image/webp";
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (startsWith(head, [0x1f, 0x8b])) return "application/gzip";
  return undefined;
}

// 扩展名对应的类型。只列内容开头认不出来的；图片不在这里，扩展名是图片而内容不是的，不当图片。
const BY_EXT: Record<string, string> = {
  txt: "text/plain",
  log: "text/plain",
  out: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  jsonl: "application/json",
  yaml: "application/yaml",
  yml: "application/yaml",
  toml: "application/toml",
  xml: "application/xml",
  sh: "application/x-sh",
  sql: "application/sql",
  js: "application/javascript",
  zip: "application/zip",
  tar: "application/x-tar",
  tgz: "application/gzip",
  gz: "application/gzip",
  "7z": "application/x-7z-compressed",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

// 能按 UTF-8 读、没有 NUL 字节。`head` 可能在一个多字节字符中间截断，末尾不完整的那个字符不算错。
function looksLikeText(head: Uint8Array): boolean {
  if (head.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    // fatal 模式下遇到不是 UTF-8 的字节会抛错，这里就是要用它判断
    return false;
  }
}

/**
 * 按内容开头和文件名判断一个附件的类型（见本文件开头）。
 * @param head 内容的开头，取前 64 KB 左右就够
 */
export function detectMime(name: string, head: Uint8Array): string {
  const sniffed = sniff(head);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  if (sniffed === "application/gzip" && BY_EXT[ext] === "application/gzip") return sniffed;
  if (sniffed) return sniffed;
  // ZIP 的开头对 docx、xlsx 这类也一样，按扩展名细分。
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]))
    return BY_EXT[ext]?.startsWith("application/") && ext !== "json" ? BY_EXT[ext] : "application/zip";
  const text = looksLikeText(head);
  const known = BY_EXT[ext];
  if (known && (text || !/^(text\/|application\/(json|yaml|toml|xml|x-sh|sql|javascript))/.test(known)))
    return known;
  return text ? "text/plain" : "application/octet-stream";
}

/**
 * 校验发消息时带的附件 id。
 * @param raw 请求体里 `attachments` 的原值，可以没有
 * @returns 去重前原样顺序的 id；没有附件时是空数组
 * @throws `AttachmentError`：不是字符串数组、超过 `ATTACHMENTS_MAX` 个、有重复、文件不存在、不是这个成员上传的、
 *   已经用在别的消息里、是成果的文件
 */
export async function checkAttachments(
  db: Db,
  raw: unknown,
  memberId: string,
): Promise<string[]> {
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
 * 定期删掉没人引用的文件：上传了 24 小时还没用在消息里的附件、所在的消息被删掉的附件、被删掉的成果。
 * server 启动时调用一次，立即清一次，之后每小时一次。出错只打印。
 * @returns 停下定时器的函数
 */
export function startFileSweeper(store: FileStore): () => void {
  const sweep = () =>
    store
      .sweepOrphans(new Date(Date.now() - UPLOAD_TTL_MS))
      .then((removed) => {
        if (removed > 0) console.log(`清掉了 ${removed} 个没人引用的文件`);
      })
      .catch((error: unknown) => console.error("清理没人引用的文件失败：", error));
  void sweep();
  const timer = setInterval(sweep, SWEEP_EVERY_MS);
  // 只剩这个定时器时不拦着进程退出。
  timer.unref();
  return () => clearInterval(timer);
}
