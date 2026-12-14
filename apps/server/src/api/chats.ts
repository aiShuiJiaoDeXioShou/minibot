/**
 * 对话的接口（PRD C-1）：`GET /chats` 列出每个 Bot 自己的对话和全部群聊，`POST /chats` 建一个群聊。
 * Bot 自己的对话不在这里建，随 Bot 新建和删除（`bots.ts`）。取消息、发消息的接口在 `messages.ts`。
 *
 * 群聊的名称 1～40 个字符，可以重名：群聊用 id 区分，没有哪里按名称找它。
 */
import type { Chat, CreateChatBody } from "@minibot/protocol/api";
import { asc, eq, max } from "drizzle-orm";
import { Hono } from "hono";
import { channels, messages } from "../schema.ts";
import { type ApiDeps, type ApiEnv, currentMember, jsonBody, text } from "./http.ts";

const NAME_MAX = 40;

/** 对话的两个接口，挂在 `/api` 下。 */
export function chatsApi({ db, events }: ApiDeps) {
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
    const chats = rows.map((row): Chat => {
      const last = row.lastMessageAt && { lastMessageAt: row.lastMessageAt.getTime() };
      // 表上的约束保证 `bot_id` 和 `name` 恰好有一个有值。
      return row.botId === null
        ? { id: row.id, kind: "group", name: row.name ?? "", ...last }
        : { id: row.id, kind: "bot", botId: row.botId, ...last };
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
    return c.json({ id: row!.id, kind: "group", name: body.name } satisfies Chat);
  });

  return api;
}
