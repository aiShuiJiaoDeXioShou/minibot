/**
 * 成果的接口（D2）：`GET /deliverables`（全团队）、`GET /bots/:id/deliverables`（一个 Bot 的）、`DELETE /deliverables/:id`，
 * 以及 runner 交付文件的入口 `POST /runner/deliver`（任务令牌鉴权，`@minibot/protocol` 的 `DELIVER_PATH`）。
 * 文件的下载和预览在 `files.ts`（同目录），存取在 `../files.ts`。
 *
 * 交付的顺序：认任务 → 校验请求头 → 存文件（边收边数字节，超限 413）→ 再确认任务还在执行 → 登记成果 → 往这次任务的回复末尾加一段
 * `deliverable`（`hub.appendPart`，它经 `runs.ts` 推给网页并存库）。存完文件之后任务结束了的，把文件删掉并回 401，不留下没人引用的成果。
 * 请求头里的文件名和说明都来自 runner，不可信：解码失败、长度不对时 400；文件名里的斜杠和控制字符换成 `_`（它只用于显示和下载）。
 *
 * 删除一份成果：先把对话里那张卡片改成「已删除」（任务还在执行时改内存里的回复，否则改库里的），再删文件（成果的行随之级联删掉）。
 */
import type { DeliverResponse } from "@minibot/protocol";
import { FILE_MAX_BYTES } from "@minibot/protocol";
import type { Deliverable, DeliverablesQuery, Ok, Part } from "@minibot/protocol/api";
import { and, desc, eq, lt, or } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "#core/db/client.ts";
import { type FileRow, FileTooLargeError, fileRef } from "../files.ts";
import { bots, deliverables, files, messages } from "#core/db/schema/index.ts";
import type { ApiDeps } from "./http.ts";
import type { ApiEnv } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { runnerJob } from "#core/http/runner-job.ts";

const NAME_MAX = 255;
const NOTE_MAX = 500;
const LIMIT_MAX = 200;
// 文件名里要换成 `_` 的：斜杠、反斜杠和控制字符。
// oxlint-disable-next-line no-control-regex -- 要换掉的正是控制字符
const UNSAFE_NAME_CHARS = /[/\\\u0000-\u001f\u007f]/g;

type DeliverableRow = typeof deliverables.$inferSelect;

function present(row: DeliverableRow, file: FileRow): Deliverable {
  return {
    id: row.id,
    botId: row.botId,
    file: fileRef(file),
    ...(row.note !== null && { note: row.note }),
    ...(row.channelId !== null && { chatId: row.channelId }),
    ...(row.messageId !== null && { messageId: row.messageId }),
    createdAt: row.createdAt.getTime(),
  };
}

/**
 * 解码一个用 `encodeURIComponent` 编码过的请求头。
 * @throws 解码失败时抛 400，原因是给模型看的
 */
function decodeHeader(raw: string, label: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    // 不是合法的百分号编码：按请求不对处理。
    throw new HttpError(400, `${label}没有按 encodeURIComponent 编码`);
  }
}

/**
 * 交付的文件名：解码、去掉首尾空白，斜杠和控制字符换成 `_`。
 * @throws 没有、解码失败、超过 255 个字符时抛 400
 */
function deliveredName(raw: string | undefined): string {
  const name = decodeHeader(raw ?? "", "文件名")
    .trim()
    .replace(UNSAFE_NAME_CHARS, "_");
  if (!name) throw new HttpError(400, "缺少文件名（X-File-Name）");
  if (name.length > NAME_MAX) throw new HttpError(400, `文件名不能超过 ${NAME_MAX} 个字符`);
  return name;
}

function parseQuery(query: Record<string, string | undefined>): DeliverablesQuery {
  const { before, limit } = query;
  if (limit !== undefined && (!/^\d{1,3}$/.test(limit) || +limit < 1 || +limit > LIMIT_MAX))
    throw new HttpError(400, `limit 要是 1 到 ${LIMIT_MAX} 之间的整数`);
  return { ...(before !== undefined && { before }), ...(limit !== undefined && { limit: +limit }) };
}

/**
 * 取成果，最新的在前（同一时刻的按 id 倒序，和分页的游标一致）。
 * @param botId 只取这个 Bot 的；不写取全团队的
 * @throws `before` 不是现有成果的 id 时抛 400
 */
async function list(db: Db, query: DeliverablesQuery, botId?: string): Promise<Deliverable[]> {
  const where = [];
  if (botId) where.push(eq(deliverables.botId, botId));
  if (query.before !== undefined) {
    const [cursor] = await db
      .select({ id: deliverables.id, createdAt: deliverables.createdAt })
      .from(deliverables)
      .where(eq(deliverables.id, query.before));
    if (!cursor) throw new HttpError(400, "before 不是现有的成果");
    where.push(
      or(
        lt(deliverables.createdAt, cursor.createdAt),
        and(eq(deliverables.createdAt, cursor.createdAt), lt(deliverables.id, cursor.id)),
      ),
    );
  }
  const select = db
    .select()
    .from(deliverables)
    .innerJoin(files, eq(files.id, deliverables.fileId))
    .where(and(...where))
    .orderBy(desc(deliverables.createdAt), desc(deliverables.id));
  const rows = query.limit === undefined ? await select : await select.limit(query.limit);
  return rows.map((row) => present(row.deliverables, row.files));
}

/** 成果的接口，挂在 `/api` 下。 */
export function deliverablesApi({ db, hub, files: store, events }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/deliverables", async (c) => c.json(await list(db, parseQuery(c.req.query()))));

  api.get("/bots/:id/deliverables", async (c) => {
    const botId = c.req.param("id");
    const [bot] = await db.select({ id: bots.id }).from(bots).where(eq(bots.id, botId));
    if (!bot) throw new HttpError(404, "没有这个 Bot");
    return c.json(await list(db, {}, botId));
  });

  api.delete("/deliverables/:id", async (c) => {
    const [row] = await db
      .select()
      .from(deliverables)
      .where(eq(deliverables.id, c.req.param("id")));
    if (!row) throw new HttpError(404, "没有这份成果");
    if (row.messageId !== null) await markRemoved(row);
    await store.remove(row.fileId);
    events.publish({ type: "changed", resource: "deliverables" });
    return c.json({ ok: true } satisfies Ok);
  });

  // 把对话里那张卡片改成「已删除」。任务还在执行时回复以内存里的为准（任务结束时整份写库），所以两处都改。
  async function markRemoved(row: DeliverableRow) {
    const removed = (part: Part): Part =>
      part.kind === "deliverable" && part.deliverableId === row.id
        ? { ...part, removed: true }
        : part;
    const job = row.runId !== null ? hub.job(row.runId) : undefined;
    const [message] = await db
      .select({ id: messages.id, chatId: messages.channelId, parts: messages.parts })
      .from(messages)
      .where(eq(messages.id, row.messageId!));
    if (!message) return;
    const parts = job ? job.parts : message.parts;
    const index = parts.findIndex((p) => p.kind === "deliverable" && p.deliverableId === row.id);
    if (index < 0) return;
    const part = removed(parts[index]!);
    // 内存里的回复：换掉这一段（不改原来那个对象，见 `hub.job` 的说明）。
    if (job) job.parts[index] = part;
    await db
      .update(messages)
      .set({ parts: message.parts.map(removed) })
      .where(eq(messages.id, message.id));
    events.publish({ type: "part", chatId: message.chatId, messageId: message.id, index, part });
  }

  api.post("/runner/deliver", async (c) => {
    const job = runnerJob(c, hub);
    // 一台出了问题的机器可以拿着自己的任务令牌不停地交付：按任务限个数，免得把 server 的磁盘写满。
    const delivered = hub.job(job.id)?.parts.filter((part) => part.kind === "deliverable").length;
    if ((delivered ?? 0) >= DELIVERABLES_PER_JOB_MAX)
      throw new HttpError(
        429,
        `这次任务已经交付了 ${DELIVERABLES_PER_JOB_MAX} 个文件，不能再交付。把剩下的打包成一个文件，或者留到下一次任务`,
      );
    const name = deliveredName(c.req.header("x-file-name"));
    const toolCallId = c.req.header("x-tool-call-id")?.trim() ?? "";
    if (!toolCallId || toolCallId.length > 200)
      throw new HttpError(400, "缺少这次工具调用的 id（X-Tool-Call-Id）");
    const rawNote = c.req.header("x-note");
    const note = rawNote === undefined ? "" : decodeHeader(rawNote, "说明").trim();
    if (note.length > NOTE_MAX) throw new HttpError(400, `说明不能超过 ${NOTE_MAX} 个字符`);
    const declared = Number(c.req.header("content-length"));
    if (declared > FILE_MAX_BYTES) throw tooLarge();

    let file: FileRow;
    try {
      file = await store.save({
        name,
        body: c.req.raw.body ?? new Uint8Array(),
        max: FILE_MAX_BYTES,
      });
    } catch (error) {
      if (error instanceof FileTooLargeError) throw tooLarge();
      throw error;
    }
    const [message] = await db
      .select({ id: messages.id, chatId: messages.channelId })
      .from(messages)
      .where(eq(messages.runId, job.id));
    const id = crypto.randomUUID();
    const part: Part = {
      kind: "deliverable",
      deliverableId: id,
      toolCallId,
      file: fileRef(file),
      ...(note && { note }),
    };
    // 上传要一点时间，这期间任务可能已经结束（被停止、Bot 被删）：那就不登记，文件也不留。
    if (!hub.job(job.id)) {
      await store.remove(file.id);
      throw new HttpError(401, "任务令牌无效或任务已结束");
    }
    try {
      await db.insert(deliverables).values({
        id,
        fileId: file.id,
        botId: job.botId,
        channelId: message?.chatId,
        messageId: message?.id,
        runId: job.id,
        note: note || null,
      });
    } catch (error) {
      await store.remove(file.id);
      throw error;
    }
    if (hub.appendPart(job.id, part) === undefined) {
      await store.remove(file.id);
      throw new HttpError(401, "任务令牌无效或任务已结束");
    }
    events.publish({ type: "changed", resource: "deliverables" });
    return c.json({ id, name, size: file.size } satisfies DeliverResponse);
  });

  return api;
}

/** 一次任务最多交付几个文件。 */
const DELIVERABLES_PER_JOB_MAX = 50;

const tooLarge = () =>
  new HttpError(
    413,
    `文件超过 ${FILE_MAX_BYTES / 1024 / 1024} MB 的上限，没有交付。可以先压缩，或者拆成几个文件分别交付`,
  );
