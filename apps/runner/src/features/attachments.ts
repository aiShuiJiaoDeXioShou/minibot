/**
 * D7 附件：任务开始前把 `job.attachments` 经 `ATTACHMENT_PATH` 下载到机器上的 `attachments/<messageId>/<文件名>`（`home.ts` 的 `attachmentDir`），
 * 在交给模型的那条消息后面写明每个附件的路径、大小、类型；所选的模型支持图片输入（`job.model.input` 里有 `image`）时，
 * 图片附件同时作为图片交给模型。插话带来的附件（`steer.attachments`）由 `jobs/jobs.ts` 调 `receiveAttachments` 同样处理。
 *
 * - 机器上的文件名由 `localNames` 定：server 给的名字已经清洗过，这里再按本机文件系统的限制处理一遍（去掉路径分隔符和控制字符、
 *   不超过 200 个字节），同一条消息里重名的（不区分大小写）在扩展名前加「 (2)」「 (3)」。只由附件清单决定，
 *   同一条消息 @ 了这台机器上的几个 Bot 时，它们算出的路径相同、共用一份文件。
 * - 先下载到同一目录下的临时文件，大小对上了再改名，所以目录里只会有完整的文件；同一个路径在这个进程里同时只下载一次，
 *   已经有同样大小的文件时不再下载。
 * - 下载失败的不让任务失败：在消息里写明哪个附件没拿到、为什么，任务照常进行。
 * - 下载下来的附件不随任务结束删除（Bot 之后几次任务还可能用到）。每次准备附件时顺带清理：7 天没动过的消息目录删掉，
 *   总量超过 1 GB 时从最旧的删起；这次要用的目录不删。
 */
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, utimes } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  ATTACHMENT_PATH,
  FILE_MAX_BYTES,
  type JobAttachment,
  type JobModel,
} from "@minibot/protocol";
import type { Feature, FeatureContext, Prepared } from "./features.ts";
import { attachmentDir, dataDir, isSafeId } from "#machine/home.ts";

/** 单张图片附件超过这么大时只给路径，不作为图片内容交给模型。 */
const IMAGE_TO_MODEL_MAX = 5 * 1024 * 1024;

/** 模型能直接看的图片类型（PRD C-12）。 */
const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** 机器上的消息目录多久没动过就删。 */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** 机器上全部附件最多占这么大，超过时从最旧的消息目录删起。 */
const TOTAL_MAX = 1024 * 1024 * 1024;

/** 两次清理至少隔这么久。 */
const CLEAN_EVERY_MS = 60 * 60 * 1000;

/** 机器上文件名最多几个字节（常见文件系统的上限是 255，留出「 (10)」和临时文件后缀的余量）。 */
const NAME_MAX_BYTES = 200;

// 控制字符和方向控制字符：文件名里不要。
// oxlint-disable-next-line no-control-regex -- 这里就是要匹配并去掉控制字符
const UNSAFE = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

const byteLength = (text: string) => Buffer.byteLength(text);

// 按字节截断，不截断在一个字符中间。
function clipBytes(text: string, max: number): string {
  let out = "";
  for (const char of text) {
    if (byteLength(out + char) > max) break;
    out += char;
  }
  return out;
}

/**
 * 把一个附件的名字变成本机能用、不会让路径逃出目录的文件名：路径分隔符换成 `_`，去掉控制字符，`.`、`..`、空的换成 `file`，
 * 超过 `NAME_MAX_BYTES` 个字节时截掉主名的末尾、保留扩展名。
 */
export function safeName(raw: string): string {
  let name = raw.replace(UNSAFE, "").replace(/[/\\]/g, "_").trim();
  if (name === "" || /^\.+$/.test(name)) name = "file";
  if (byteLength(name) <= NAME_MAX_BYTES) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && byteLength(name.slice(dot)) <= 20 ? name.slice(dot) : "";
  return clipBytes(name.slice(0, name.length - ext.length), NAME_MAX_BYTES - byteLength(ext)) + ext;
}

/**
 * 一条消息里每个附件在机器上的文件名，和清单的顺序一一对应。先 `safeName`，重名的（不区分大小写，macOS 的文件系统默认如此）
 * 在扩展名前加「 (2)」「 (3)」……，加了之后还重名的接着往上数。
 */
export function localNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((raw) => {
    const name = safeName(raw);
    const dot = name.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}

/** 字节数写成给人看的大小，如 `12.3 KB`。 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 一个附件处理完的结果：下载到了哪里，或者为什么没拿到；`image` 是交给模型的图片说明。 */
export type Received = {
  attachment: JobAttachment;
  path: string;
  error?: string;
  /** 图片附件才有：`shown` 是图片内容给了模型；`no-model` 是模型不支持看图；`too-big` 是超过了 `IMAGE_TO_MODEL_MAX`。 */
  image?: "shown" | "no-model" | "too-big";
};

/**
 * 写给模型的那段说明：每个附件一行，写明路径、大小、类型，图片有没有给它看；没拿到的写明原因。
 * @param steer 为真时是插话带来的附件，措辞上不说「这条消息」
 */
export function describeAttachments(list: readonly Received[], steer = false): string {
  if (list.length === 0) return "";
  const lines = list.map(({ attachment: a, path, error, image }) => {
    if (error) return `- 「${a.name}」没有拿到：${error}。需要的话请成员重新发送。`;
    const notes = [formatSize(a.size), a.mime];
    if (image === "shown") notes.push("图片内容已经一并给你看了");
    if (image === "too-big")
      notes.push(`图片超过 ${formatSize(IMAGE_TO_MODEL_MAX)}，没有给你看图片内容`);
    if (image === "no-model") notes.push("你现在用的模型看不了图片，只给了路径");
    return `- ${path}（${notes.join("，")}）`;
  });
  const lead = steer ? "成员在插话里附了" : "成员随这次的消息附了";
  const blocks = [
    `【附件】${lead} ${list.length} 个文件，已经下载到这台机器上，可以用 read、bash 去读：\n${lines.join("\n")}`,
  ];
  if (list.some((r) => r.image === "no-model"))
    blocks.push(
      "你看不了上面的图片。告诉成员你看不了图，请他们在 Bot 的设置里换一个支持图片的模型，或者用文字描述图片里的内容。",
    );
  return blocks.join("\n");
}

/**
 * 决定清理时删哪些消息目录：7 天没动过的，以及总量超过 `TOTAL_MAX` 时最旧的那些。`keep` 里的不删。
 * @returns 要删的目录名
 */
export function planCleanup(
  dirs: readonly { name: string; mtimeMs: number; size: number }[],
  now: number,
  keep: ReadonlySet<string>,
): string[] {
  const removed = new Set<string>();
  for (const dir of dirs)
    if (!keep.has(dir.name) && now - dir.mtimeMs > KEEP_MS) removed.add(dir.name);
  let total = dirs.reduce((sum, dir) => sum + (removed.has(dir.name) ? 0 : dir.size), 0);
  for (const dir of dirs.toSorted((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total <= TOTAL_MAX) break;
    if (keep.has(dir.name) || removed.has(dir.name)) continue;
    removed.add(dir.name);
    total -= dir.size;
  }
  return [...removed];
}

let lastClean = 0;

// 清理附件目录，最多一小时一次。出错只打印：清理失败不影响这次任务。
async function cleanup(keep: ReadonlySet<string>) {
  if (Date.now() - lastClean < CLEAN_EVERY_MS) return;
  lastClean = Date.now();
  const root = join(dataDir, "attachments");
  try {
    const names = await readdir(root).catch(() => []);
    const dirs = await Promise.all(
      names.map(async (name) => {
        const dir = join(root, name);
        const info = await stat(dir);
        const files = info.isDirectory() ? await readdir(dir) : [];
        const sizes = await Promise.all(
          files.map((file) =>
            stat(join(dir, file)).then(
              (s) => s.size,
              () => 0,
            ),
          ),
        );
        return { name, mtimeMs: info.mtimeMs, size: sizes.reduce((a, b) => a + b, 0) };
      }),
    );
    for (const name of planCleanup(dirs, Date.now(), keep))
      await rm(join(root, name), { recursive: true, force: true });
  } catch (error) {
    console.error("runner: 清理附件目录失败：", error);
  }
}

// 同一个路径同时只下载一次：同一条消息 @ 了这台机器上的几个 Bot 时，几个任务同时来下载。
const inFlight = new Map<string, Promise<void>>();

async function fetchTo(url: string, token: string, path: string, size: number) {
  const existing = await stat(path).catch(() => undefined);
  if (existing?.isFile() && existing.size === size) return;
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => undefined)) as { error?: unknown } | undefined;
    throw new Error(typeof body?.error === "string" ? body.error : `server 返回 ${res.status}`);
  }
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID().slice(0, 8)}.part`;
  try {
    let got = 0;
    const counted = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream).map(
      (chunk: Buffer) => {
        got += chunk.length;
        if (got > FILE_MAX_BYTES) throw new Error("下载到的内容超过了 20 MB 的上限");
        return chunk;
      },
    );
    await pipeline(counted, createWriteStream(tmp));
    if (got !== size) throw new Error(`下载到 ${got} 个字节，和应有的 ${size} 个对不上`);
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

// 不随任务停止而中断：同一份文件可能是几个任务共用的，最多 20 MB，下完也不浪费。
function download(url: string, token: string, path: string, size: number) {
  const running = inFlight.get(path);
  if (running) return running;
  const started = fetchTo(url, token, path, size).finally(() => inFlight.delete(path));
  inFlight.set(path, started);
  return started;
}

/**
 * 下载一批附件（同一个任务的，可能来自不同的消息）并准备交给模型的内容。不会抛错：下载失败的写进说明里。
 * @param steer 为真时是插话带来的附件
 * @returns 写给模型的说明和要一起交给模型的图片；清单为空时什么都没有
 */
export async function receiveAttachments(
  serverUrl: string,
  token: string,
  model: JobModel,
  list: readonly JobAttachment[],
  steer = false,
): Promise<Required<Prepared>> {
  if (list.length === 0) return { text: "", images: [] };
  const seesImages = model.input?.includes("image") ?? false;
  const byMessage = new Map<string, JobAttachment[]>();
  for (const a of list) byMessage.set(a.messageId, [...(byMessage.get(a.messageId) ?? []), a]);
  await cleanup(new Set(byMessage.keys()));

  const received = new Map<JobAttachment, Received>();
  await Promise.all(
    [...byMessage].flatMap(([messageId, group]) => {
      if (!isSafeId(messageId)) {
        for (const a of group)
          received.set(a, { attachment: a, path: "", error: "消息 id 含有不允许的字符" });
        return [];
      }
      const names = localNames(group.map((a) => a.name));
      return group.map(async (a, i) => {
        const path = join(attachmentDir(messageId), names[i]!);
        const url = `${serverUrl}${ATTACHMENT_PATH}/${encodeURIComponent(a.id)}`;
        try {
          await download(url, token, path, a.size);
          received.set(a, { attachment: a, path });
        } catch (error) {
          received.set(a, { attachment: a, path, error: (error as Error).message });
        }
      });
    }),
  );

  const images: { mime: string; data: string }[] = [];
  const ordered = list.map((a) => received.get(a)!);
  for (const r of ordered) {
    if (r.error || !IMAGE_MIMES.has(r.attachment.mime)) continue;
    if (!seesImages) r.image = "no-model";
    else if (r.attachment.size > IMAGE_TO_MODEL_MAX) r.image = "too-big";
    else {
      try {
        images.push({ mime: r.attachment.mime, data: (await readFile(r.path)).toString("base64") });
        r.image = "shown";
      } catch (error) {
        r.error = `下载了但读不出来：${(error as Error).message}`;
      }
    }
  }
  // 目录的修改时间是清理时判断新旧的依据；共用的旧目录这次又用到了，算作新的。
  for (const messageId of byMessage.keys())
    if (isSafeId(messageId))
      await utimes(attachmentDir(messageId), new Date(), new Date()).catch(() => {
        // 目录不存在（这条消息的附件全部没下载成功）时没有可更新的，忽略。
      });
  return { text: describeAttachments(ordered, steer), images };
}

/** 下载这次任务的附件并说明它们在哪里。没有附件时什么都不做。 */
function prepareAttachments(ctx: FeatureContext): Promise<Prepared | void> {
  if (ctx.job.attachments.length === 0) return Promise.resolve();
  return receiveAttachments(ctx.serverUrl, ctx.job.token, ctx.job.model, ctx.job.attachments);
}

/** 附件这条功能。 */
export const attachmentsFeature: Feature = { prepare: prepareAttachments };
