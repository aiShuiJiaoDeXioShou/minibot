/**
 * 消息和任务的接口（PRD C-1 ～ C-5）：`GET /chats/:id/messages` 分页取消息，`POST /chats/:id/messages` 发一条消息，
 * `POST /runs/:id/stop` 停止一次任务。这里只做校验和把结果转成响应，存消息、唤醒 Bot、合并执行中的回复都在 `runs.ts`。
 *
 * - 消息 1～20000 个字符（和 Bot 的职责说明一样长，够贴一段日志），首尾的空白去掉。带附件（D7）时可以是空的；
 *   附件先校验（`../attachments.ts` 的 `checkAttachments`），再和消息一起存。
 * - 发消息的响应在被唤醒的 Bot 的任务下发之后才返回，但不等任务做完；Bot 的回复从 `/ws` 来。
 * - 停止任务任何成员都可以；任务已经结束也返回成功，只有这个任务不存在（或已经随 Bot 删掉）才是 404。
 */
import type {
  Message,
  MessagePage,
  MessagesQuery,
  Ok,
  SendMessageBody,
} from "@minibot/protocol/api";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { AttachmentError, checkAttachments } from "../attachments.ts";
import { channels, messages } from "#core/db/schema/index.ts";
import { type ApiDeps, text } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";
import { pgErrorCode } from "#core/db/client.ts";
import { markRead, publishRead } from "./reads.ts";

const TEXT_MAX = 20_000;
const LIMIT_DEFAULT = 50;
const LIMIT_MAX = 200;

function parseQuery(query: Record<string, string | undefined>): MessagesQuery & { limit: number } {
  const { before, limit } = query;
  if (limit !== undefined && (!/^\d{1,3}$/.test(limit) || +limit < 1 || +limit > LIMIT_MAX))
    throw new HttpError(400, `limit 要是 1 到 ${LIMIT_MAX} 之间的整数`);
  return { ...(before !== undefined && { before }), limit: limit ? +limit : LIMIT_DEFAULT };
}

/** 消息和任务的三个接口，挂在 `/api` 下。 */
export function messagesApi({ db, events, runs }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/chats/:id/messages", async (c) => {
    const chatId = c.req.param("id");
    const query = parseQuery(c.req.query());
    const [chat] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(eq(channels.id, chatId));
    if (!chat) throw new HttpError(404, "没有这个对话");
    if (query.before !== undefined) {
      const [cursor] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.id, query.before), eq(messages.channelId, chatId)));
      if (!cursor) throw new HttpError(400, "before 不是这个对话里的消息");
    }
    return c.json((await runs.page(chatId, query.before, query.limit)) satisfies MessagePage);
  });

  api.post("/chats/:id/messages", async (c) => {
    const raw = await jsonBody(c);
    const member = currentMember(c);
    const attachments = await checkAttachments(db, raw.attachments, member.id).catch(
      (error: unknown) => {
        if (error instanceof AttachmentError) throw new HttpError(error.status, error.message);
        throw error;
      },
    );
    const body: SendMessageBody = {
      text: text(raw, "text", "消息", { max: TEXT_MAX, min: attachments.length > 0 ? 0 : 1 }),
      ...(attachments.length > 0 && { attachments }),
    };
    const sent = await runs
      .dispatch({
        chatId: c.req.param("id"),
        author: { kind: "member", id: member.id },
        text: body.text,
        attachments,
      })
      .catch((error: unknown) => {
        // 校验之后、存消息之前，附件被另一条同时发出的消息用掉了，或者刚好过期被清掉了。
        const code = pgErrorCode(error);
        if (code === "23505") throw new HttpError(409, "附件已经发过了，请重新上传");
        if (code === "23503") throw new HttpError(400, "附件不存在或已过期，请重新上传");
        throw error;
      });
    if (!sent) throw new HttpError(404, "没有这个对话");
    // 发消息的人读到了自己这条（D3）。
    const read = await markRead(db, member.id, sent.message.chatId, sent.message.id);
    publishRead(events, member.id, sent.message.chatId, read);
    return c.json(sent.message satisfies Message);
  });

  api.post("/runs/:id/stop", async (c) => {
    if (!(await runs.stop(c.req.param("id")))) throw new HttpError(404, "没有这个任务");
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
