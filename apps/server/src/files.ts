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
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FilePreview, FileRef } from "@minibot/protocol/api";
import { and, eq, lt, notExists } from "drizzle-orm";
import type { Db } from "./db.ts";
import { deliverables, files, messageAttachments } from "./schema.ts";

/** 文件内容默认存在这里：`<数据目录>/files`，数据目录是环境变量 `MINIBOT_HOME`，默认 `~/.minibot`（和 `llm.ts` 的 `piDir` 同一个数据目录）。 */
export const filesDir = resolve(process.env.MINIBOT_HOME ?? join(homedir(), ".minibot"), "files");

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
  /** 原来的文件名，只用于显示和下载。 */
  name: string;
  /** 内容类型，如 `text/plain`；不知道时写 `application/octet-stream`。 */
  mime: string;
  /** 内容：整块的字节，或者一个流（如请求体 `req.raw.body`）。 */
  body: Uint8Array | ReadableStream<Uint8Array> | Readable;
  /** 最多多少字节，超过时抛 `FileTooLargeError`。 */
  max: number;
  /** 上传附件的成员；成果不写。 */
  uploadedBy?: string;
};

const TEXT_MIME = /^(text\/|application\/(json|xml|yaml|x-yaml|toml|x-sh|javascript|sql))/;
const TEXT_EXT =
  /\.(txt|log|csv|tsv|json|jsonl|ya?ml|toml|ini|conf|cfg|env|sh|bash|py|js|ts|sql|xml|html?|css|diff|patch)$/i;
const IMAGE_MIME = /^image\/(png|jpeg|gif|webp|svg\+xml)$/;

/**
 * 按内容类型、文件名和大小决定网页上怎么预览（`FileRef.preview`）：Markdown（`.md`、`.markdown` 或 `text/markdown`）、
 * 文本类、常见的图片；文本类超过 1 MB 的不预览。
 * @returns 不能预览时返回 `undefined`
 */
export function filePreview(name: string, mime: string, size: number): FilePreview | undefined {
  if (IMAGE_MIME.test(mime)) return "image";
  const markdown = /\.(md|markdown)$/i.test(name) || mime.startsWith("text/markdown");
  if (!markdown && !TEXT_MIME.test(mime) && !TEXT_EXT.test(name)) return undefined;
  if (size > PREVIEW_TEXT_MAX) return undefined;
  return markdown ? "markdown" : "text";
}

/** 表里的一行变成接口里的 `FileRef`。 */
export function fileRef(row: FileRow): FileRef {
  const preview = filePreview(row.name, row.mime, row.size);
  return {
    id: row.id,
    name: row.name,
    size: row.size,
    mime: row.mime,
    ...(preview && { preview }),
  };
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
        await rename(tmp, target);
        try {
          const [row] = await db
            .insert(files)
            .values({ id, name: input.name, mime: input.mime, size, uploadedBy: input.uploadedBy })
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
     * 删掉没有被成果或附件引用、而且在 `before` 之前建的文件。上传了还没发出去的附件也是没被引用的，
     * 所以 `before` 要留出余量（如 24 小时前），不能是现在。
     * @returns 删了几个
     */
    async sweepOrphans(before: Date): Promise<number> {
      const orphans = await db
        .select({ id: files.id })
        .from(files)
        .where(
          and(
            lt(files.createdAt, before),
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
  };
}
