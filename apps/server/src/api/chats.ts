/**
 * 对话的接口（PRD C-1）：`GET /chats` 列出每个 Bot 自己的对话和全部群聊，`POST /chats` 建一个群聊，
 * `GET /chats/:id/impact` 和 `DELETE /chats/:id` 是删除群聊前的确认和删除。
 * Bot 自己的对话不在这里建，也不能在这里删，随 Bot 新建和删除（`bots.ts`）。取消息、发消息的接口在 `messages.ts`。
 *
 * 群聊的名称 1～40 个字符，可以重名：群聊用 id 区分，没有哪里按名称找它。
 */
import type { Chat, ChatImpact, CreateChatBody, Ok } from "@minibot/protocol/api";
import { and, asc, count, eq, max } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "#core/db/client.ts";
import {
  channels,
  messages,
  routines as routinesTable,
  runs as runsTable,
} from "#core/db/schema/index.ts";
import { type ApiDeps, text } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";
import { readStates } from "./reads.ts";

const NAME_MAX = 40;

// 找一个群聊：不存在时 404，是 Bot 自己的对话时 409。
async function groupChat(db: Db, id: string): Promise<void> {
  const [chat] = await db
    .select({ botId: channels.botId })
    .from(channels)
    .where(eq(channels.id, id));
  if (!chat) throw new HttpError(404, "没有这个群聊");
  if (chat.botId !== null)
    throw new HttpError(409, "Bot 自己的对话不能删除，它跟着 Bot 走。要删掉它，就删除这个 Bot");
}

/** 对话的四个接口，挂在 `/api` 下。 */
export function chatsApi({ db, events, hub, runs, routines }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/chats", async (c) => {
    const rows = await db
      .select({
        id: channels.id,
        botId: channels.botId,
        name: channels.name,
        lastMessageAt: max(messages.createdAt),
      })
      .from(channels)
      .leftJoin(messages, eq(messages.channelId, channels.id))
      .groupBy(channels.id)
      .orderBy(asc(channels.createdAt), asc(channels.id));
    const reads = await readStates(db, currentMember(c).id);
    const chats = rows.map((row): Chat => {
      const last = row.lastMessageAt && { lastMessageAt: row.lastMessageAt.getTime() };
      // 两次查询之间新建的对话不在 `reads` 里，按还没有消息算。
      const read = reads.get(row.id) ?? { unread: false };
      // 表上的约束保证 `bot_id` 和 `name` 恰好有一个有值。
      return row.botId === null
        ? { id: row.id, kind: "group", name: row.name ?? "", ...last, ...read }
        : { id: row.id, kind: "bot", botId: row.botId, ...last, ...read };
    });
    return c.json(chats satisfies Chat[]);
  });

  api.post("/chats", async (c) => {
    const body: CreateChatBody = {
      name: text(await jsonBody(c), "name", "名称", { max: NAME_MAX }),
    };
    const [row] = await db
      .insert(channels)
      .values({ name: body.name, createdBy: currentMember(c).id })
      .returning({ id: channels.id });
    events.publish({ type: "changed", resource: "chats" });
    return c.json({ id: row!.id, kind: "group", name: body.name, unread: false } satisfies Chat);
  });

  api.get("/chats/:id/impact", async (c) => {
    const id = c.req.param("id");
    await groupChat(db, id);
    const [counted] = await db
      .select({ n: count() })
      .from(messages)
      .where(eq(messages.channelId, id));
    const targeted = await db
      .select({ id: routinesTable.id, name: routinesTable.name, botId: routinesTable.botId })
      .from(routinesTable)
      .where(eq(routinesTable.channelId, id))
      .orderBy(asc(routinesTable.createdAt), asc(routinesTable.id));
    return c.json({ messages: counted?.n ?? 0, routines: targeted } satisfies ChatImpact);
  });

  // 先停掉在这里执行的任务并等它们写完库（和删除 Bot 一样），再删例行任务和群聊。
  // 例行任务经 `routines.remove` 删：外键的级联也会删掉它们，但那样定时器还排着，要等到点才发现。
  api.delete("/chats/:id", async (c) => {
    const id = c.req.param("id");
    await groupChat(db, id);
    const running = await db
      .select({ id: runsTable.id })
      .from(runsTable)
      .where(and(eq(runsTable.channelId, id), eq(runsTable.status, "running")));
    hub.stopJobs(running.map((run) => run.id));
    await runs.settled();
    const targeted = await db
      .select({ id: routinesTable.id })
      .from(routinesTable)
      .where(eq(routinesTable.channelId, id));
    for (const routine of targeted) await routines.remove(routine.id);
    await db.delete(channels).where(eq(channels.id, id));
    events.publish({ type: "changed", resource: "chats" });
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
