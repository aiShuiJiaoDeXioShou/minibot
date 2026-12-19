/**
 * server 上的文件存储（成果和附件共用，D2、D7）：内容存在 `<数据目录>/files/` 下，元数据登记在 `files` 表。
 * 只管存取，不管 HTTP：上传和下载的接口、谁能引用哪个文件，由 `deliverables.ts`、`attachments.ts` 和它们的接口文件处理。
 *
 * - 磁盘上的路径只由 id 决定：`files/<id 的前两个字符>/<id>`。原来的文件名只存在表里，不拼进路径，所以不用担心
 *   文件名里的 `..`、斜杠和不能做文件名的字符；分一层子目录是为了单个目录里的文件不至于太多。
 * - 写入先落到 `files/tmp/` 下的临时文件，边写边数字节，超过上限立即停下、删掉临时文件并抛 `FileTooLargeError`；
 *   写完再改名到正式位置、插入表里的一行。改名之后插入失败时把文件删掉，所以不会留下表里没有的文件。
 *   反过来，表里有、磁盘上没有（被人手动删了）时 `open` 返回 `undefined`，和不存在一样。
 * - 删除先删行再删文件：删文件失败只打印，留下的文件不再被任何行指向，没有坏处。
 * - 不再被 `deliverables`、`message_attachments` 引用的文件由 `sweepOrphans` 清掉：删 Bot、删对话时级联删掉的只是引用，
 *   附件上传后一直没发出去的也靠它清。
 */
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, type ReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FilePreview, FileRef } from "@minibot/protocol/api";
import { and, eq, isNull, lt, notExists, or, sql } from "drizzle-orm";
import type { Db } from "#core/db/client.ts";
import { deliverables, files, messageAttachments } from "#core/db/schema/index.ts";

/** 文件内容默认存在这里：`<数据目录>/files`，数据目录是环境变量 `MINIBOT_HOME`，默认 `~/.minibot`（和 `core/llm/llm.ts` 的 `piDir` 同一个数据目录）。 */
const filesDir = resolve(process.env.MINIBOT_HOME ?? join(homedir(), ".minibot"), "files");

/** 文本类文件预览的上限：超过它的只能下载。 */
const PREVIEW_TEXT_MAX = 1024 * 1024;

/** 一个文件在表里的那一行。 */
export type FileRow = typeof files.$inferSelect;

/** 写入的内容超过了上限。`max` 是上限的字节数，接口按它返回 413。 */
export class FileTooLargeError extends Error {
  max: number;
  constructor(max: number) {
    super(`文件超过 ${Math.round(max / 1024 / 1024)} MB 的上限`);
    this.max = max;
  }
}

/** `save` 的参数。 */
export type SaveInput = {
  /** 原来的文件名，只用于显示和下载。内容类型由 server 按内容和它判断（`detectMime`），不收上传方声明的类型。 */
  name: string;
  /** 内容：整块的字节，或者一个流（如请求体 `req.raw.body`）。 */
  body: Uint8Array | ReadableStream<Uint8Array> | Readable;
  /** 最多多少字节，超过时抛 `FileTooLargeError`。 */
  max: number;
  /** 上传附件的成员；成果不写。 */
  uploadedBy?: string;
};

// 图片只认这四种，并且要文件开头的字节对得上：SVG 能带脚本，一律不当图片。
const IMAGE_SIGNATURES: [mime: string, test: (head: Buffer) => boolean][] = [
  [
    "image/png",
    (h) => h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  ],
  ["image/jpeg", (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff],
  ["image/gif", (h) => /^GIF8[79]a/.test(h.subarray(0, 6).toString("latin1"))],
  [
    "image/webp",
    (h) =>
      h.subarray(0, 4).toString("latin1") === "RIFF" &&
      h.subarray(8, 12).toString("latin1") === "WEBP",
  ],
];

// 别的常见二进制格式，按开头的字节认，只是为了下载时的类型写得对。
const BINARY_SIGNATURES: [mime: string, magic: Buffer][] = [
  ["application/pdf", Buffer.from("%PDF-")],
  ["application/zip", Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  ["application/gzip", Buffer.from([0x1f, 0x8b])],
];

// 能读成文字的文件按扩展名给的类型；不在表里、但内容是 UTF-8 文字的是 `text/plain`。
// HTML、SVG、XML 能在浏览器里执行脚本，类型照实写；HTML 预览时仍按纯文本返回，由网页放进沙箱 iframe，SVG、XML 只能下载。
const TEXT_MIME_BY_EXT: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  jsonl: "application/jsonl",
  yaml: "application/yaml",
  yml: "application/yaml",
  html: "text/html",
  htm: "text/html",
  xhtml: "application/xhtml+xml",
  svg: "image/svg+xml",
  xml: "application/xml",
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
};

/** 不预览的文字类型：浏览器会把它们当成页面或图形执行。 */
const ACTIVE_MIME = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/xml",
  "text/xml",
]);

/** 判断类型时读文件开头的这么多字节。 */
const SNIFF_BYTES = 8192;

/** 这段字节是不是 UTF-8 的文字：没有 0 字节，按 UTF-8 解码不出错（结尾被截断的半个字符不算错）。 */
function isUtf8Text(head: Buffer, complete: boolean): boolean {
  if (head.includes(0)) return false;
  let bytes = head;
  if (!complete) {
    // 截断处可能正好落在一个多字节字符中间：退回到最后一个字符的开头之前。
    let end = head.length;
    for (let back = 1; back <= 3 && end - back >= 0; back++) {
      const byte = head[end - back]!;
      if ((byte & 0xc0) === 0x80) continue;
      if (byte >= 0xc0) end -= back;
      break;
    }
    bytes = head.subarray(0, end);
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    // 解码出错就是不是 UTF-8，这正是要判断的结果。
    return false;
  }
}

/**
 * 按文件开头的字节和文件名判断内容类型，不看上传方声明的类型（网页、runner 给的都不可信）。
 * 图片和几种常见的二进制格式按开头的字节认；其余的，内容是 UTF-8 文字时按扩展名给文字类型（不认识的扩展名是 `text/plain`），
 * 不是文字时是 `application/octet-stream`。
 * @param head 文件开头的最多 `SNIFF_BYTES` 个字节
 * @param complete `head` 是不是整个文件
 */
export function detectMime(name: string, head: Buffer, complete: boolean): string {
  for (const [mime, test] of IMAGE_SIGNATURES) if (test(head)) return mime;
  for (const [mime, magic] of BINARY_SIGNATURES)
    if (head.subarray(0, magic.length).equals(magic)) return mime;
  if (!isUtf8Text(head, complete)) return "application/octet-stream";
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  return TEXT_MIME_BY_EXT[ext] ?? "text/plain";
}

/** 是不是按 UTF-8 存的文字类型（`detectMime` 给出的那些）。 */
export function isTextMime(mime: string): boolean {
  return mime.startsWith("text/") || Object.values(TEXT_MIME_BY_EXT).includes(mime);
}

/**
 * 按存下时判断的内容类型（`detectMime`）和大小决定网页上怎么打开（`FileRef.preview`）：PNG、JPEG、GIF、WebP 是图片；
 * Markdown 渲染；HTML 在隔离的 iframe 里渲染（仍按纯文本返回内容，不让浏览器直接当页面执行）；其余的文字类型按纯文本显示，
 * 超过 1 MB 的文字和 HTML 不预览。PDF 交给浏览器默认的 PDF 查看方式；SVG、XML 等能执行脚本的不预览，只能下载。
 * @returns 不能预览时返回 `undefined`
 */
export function filePreview(mime: string, size: number): FilePreview | undefined {
  if (IMAGE_SIGNATURES.some(([image]) => image === mime)) return "image";
  if (mime === "application/pdf") return "pdf";
  if (mime === "text/html") return size <= PREVIEW_TEXT_MAX ? "html" : undefined;
  if (!isTextMime(mime) || ACTIVE_MIME.has(mime)) return undefined;
  if (size > PREVIEW_TEXT_MAX) return undefined;
  return mime === "text/markdown" ? "markdown" : "text";
}

/** 表里的一行变成接口里的 `FileRef`。 */
export function fileRef(row: FileRow): FileRef {
  const preview = filePreview(row.mime, row.size);
  return {
    id: row.id,
    name: row.name,
    size: row.size,
    mime: row.mime,
    ...(preview && { preview }),
  };
}

async function sniff(path: string, name: string, size: number): Promise<string> {
  const handle = await open(path, "r");
  try {
    const head = Buffer.alloc(Math.min(size, SNIFF_BYTES));
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    return detectMime(name, head.subarray(0, bytesRead), size <= SNIFF_BYTES);
  } finally {
    await handle.close();
  }
}

function toReadable(body: SaveInput["body"]): Readable {
  if (body instanceof Readable) return body;
  if (body instanceof Uint8Array) return Readable.from([body]);
  return Readable.fromWeb(body as import("node:stream/web").ReadableStream<Uint8Array>);
}

/** 文件存储，见 `createFileStore`。 */
export type FileStore = ReturnType<typeof createFileStore>;

/**
 * 创建文件存储。一个 server 进程建一个；测试里给一个临时目录。
 * @param dir 存内容的目录，默认 `filesDir`；不存在时第一次写入时建
 */
export function createFileStore(db: Db, dir = filesDir) {
  const pathOf = (id: string) => join(dir, id.slice(0, 2), id);

  async function remove(id: string): Promise<boolean> {
    const deleted = await db.delete(files).where(eq(files.id, id)).returning({ id: files.id });
    if (deleted.length === 0) return false;
    await rm(pathOf(id), { force: true }).catch((error: unknown) =>
      console.error(`删除文件 ${id} 的内容失败：`, error),
    );
    return true;
  }

  return {
    /**
     * 存一份内容并登记元数据。
     * @returns 表里新插入的那一行
     * @throws 超过 `max` 时抛 `FileTooLargeError`（什么都不留下）；流本身出错、磁盘写不进去、数据库出错时原样抛出
     */
    async save(input: SaveInput): Promise<FileRow> {
      const id = randomUUID();
      const tmpDir = join(dir, "tmp");
      await mkdir(tmpDir, { recursive: true });
      const tmp = join(tmpDir, id);
      let size = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          size += chunk.length;
          if (size > input.max) return done(new FileTooLargeError(input.max));
          done(null, chunk);
        },
      });
      try {
        await pipeline(toReadable(input.body), counter, createWriteStream(tmp));
        const target = pathOf(id);
        await mkdir(join(dir, id.slice(0, 2)), { recursive: true });
        const mime = await sniff(tmp, input.name, size);
        await rename(tmp, target);
        try {
          const [row] = await db
            .insert(files)
            .values({ id, name: input.name, mime, size, uploadedBy: input.uploadedBy })
            .returning();
          return row!;
        } catch (error) {
          await rm(target, { force: true });
          throw error;
        }
      } finally {
        await rm(tmp, { force: true });
      }
    },

    /**
     * 按 id 取一个文件：元数据和一个读内容的流。流由调用方读完或销毁（作为响应体交出去时由 HTTP 层负责）。
     * @returns 表里没有、或磁盘上的内容不在了时返回 `undefined`
     */
    async open(id: string): Promise<{ row: FileRow; stream: () => ReadStream } | undefined> {
      const [row] = await db.select().from(files).where(eq(files.id, id));
      if (!row) return undefined;
      const path = pathOf(row.id);
      const exists = await stat(path).then(
        (s) => s.isFile(),
        () => false,
      );
      if (!exists) return undefined;
      return { row, stream: () => createReadStream(path) };
    },

    /**
     * 删除一个文件：表里的行（引用它的成果、附件随之级联删除）和磁盘上的内容。
     * @returns 原来有没有这个文件
     */
    remove,

    /**
     * 删掉没有被成果或附件引用的文件：成员上传的（`uploadedBy` 有值）要在 `before` 之前建的，上传了还没发出去的附件也是没被引用的，
     * 所以 `before` 要留出余量（如 24 小时前），不能是现在；不是成员上传的（成果）只要建了超过 `ORPHAN_GRACE_MS`，
     * 留这一点余量是因为交付时先存文件、再登记成果，中间那一刻它也没被引用。
     * @returns 删了几个
     */
    async sweepOrphans(before: Date): Promise<number> {
      const orphans = await db
        .select({ id: files.id })
        .from(files)
        .where(
          and(
            or(
              lt(files.createdAt, before),
              and(
                isNull(files.uploadedBy),
                lt(files.createdAt, new Date(Date.now() - ORPHAN_GRACE_MS)),
              ),
            ),
            notExists(db.select().from(deliverables).where(eq(deliverables.fileId, files.id))),
            notExists(
              db.select().from(messageAttachments).where(eq(messageAttachments.fileId, files.id)),
            ),
          ),
        );
      let removed = 0;
      for (const { id } of orphans) if (await remove(id)) removed += 1;
      return removed;
    },

    /** 全部文件（成果、附件、还没发出去的附件）一共几个、占多少字节（PRD F-1：设置页的「团队」里显示）。 */
    async usage(): Promise<{ count: number; bytes: number }> {
      const [row] = await db
        .select({
          count: sql<number>`count(*)::int`,
          bytes: sql<number>`coalesce(sum(${files.size}), 0)::bigint`,
        })
        .from(files);
      return { count: Number(row?.count ?? 0), bytes: Number(row?.bytes ?? 0) };
    },
  };
}

/** 没有被引用的成果文件建了这么久才清掉，见 `sweepOrphans`。 */
const ORPHAN_GRACE_MS = 10 * 60_000;

/** 成员上传、一直没发出去的附件保留这么久（PRD C-9）。 */
const UPLOAD_KEEP_MS = 24 * 3600_000;

/**
 * 定期清掉没人引用的文件（`sweepOrphans`）：现在先清一次，之后每隔 `intervalMs` 一次。删 Bot、删对话、删成果之后
 * 级联删掉的只是引用，文件内容靠它清。出错只打印，下一次照常。
 * @returns 停止的函数；定时器不拦着进程退出
 */
export function startSweeping(store: FileStore, intervalMs = 3600_000): () => void {
  const sweep = () => {
    store
      .sweepOrphans(new Date(Date.now() - UPLOAD_KEEP_MS))
      .catch((error: unknown) => console.error("清理没人引用的文件失败：", error));
  };
  sweep();
  const timer = setInterval(sweep, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
