/**
 * 未读（D3）：`POST /chats/:id/read` 标记已读，成功后给这个成员的全部连接发 `read` 事件。
 * 对话列表里每条对话的未读状态由 `chats.ts` 的 `GET /chats` 带出，用的是这里的 `readStates`（读 `chat_reads` 表）。
 *
 * 「一条消息的时间」按它什么时候成为一条完整的新消息算（PRD C-13：Bot 的回复在执行结束、落库时才算）：
 * - 有任务的回复：任务结束了是任务的 `ended_at`；还在执行（含失联）时不算未读，标记已读时按它的 `created_at` 算。
 * - 其余消息：`created_at`。
 * `read_at` 存的是这样算出来的时间，全程在 SQL 里比较，不经过 JS 的 `Date`（库里的时间精确到微秒，转成毫秒会丢精度）。
 *
 * 标记已读读到 `messageId` 那条（含）：把按显示顺序排在它之前（含）的全部消息的时间取最大值，所以排在前面、后来才做完的回复也算读过。
 * 标记之前先等 `runs.settled()`：任务结束时网页先收到 `run` 事件、server 后写库，网页随即标记已读的话，要看到写完的 `ended_at`。
 *
 * 成员被删、对话被删时，`chat_reads` 的行由外键级联删掉；读到的消息被删时 `message_id` 置空，`read_at` 照旧有效。
 */
import type { ReadState } from "@minibot/protocol/api";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "#core/db/client.ts";
import { channels, chatReads, messages, runs } from "#core/db/schema/index.ts";
import type { ApiDeps } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";

type Row = { chat_id: string; read_at: Date | string | null; unread: boolean };

/**
 * 一个成员在每条对话（或只在 `chatId` 这一条）上的未读状态，一条 SQL 查完，不按对话逐条查。
 * @returns 对话 id 到未读状态；不存在的对话不在里面
 */
export async function readStates(
  db: Db,
  memberId: string,
  chatId?: string,
): Promise<Map<string, ReadState>> {
  // 两个 exists 分开写是为了各自走索引：第一个按 (channel_id, created_at) 找读过之后才发的消息，
  // 第二个找读过之后才做完的任务（回复发出的时间可能早于 read_at）。还在执行的任务两边都不算。
  const rows = await db.execute<Row>(sql`
    select c.id as chat_id, r.read_at,
      (
        exists (
          select 1 from ${messages} m left join ${runs} t on t.id = m.run_id
          where m.channel_id = c.id
            and (r.read_at is null or m.created_at > r.read_at)
            and not (m.author_kind = 'member' and m.author_id = ${memberId})
            and (t.id is null or t.status <> 'running')
        )
        or exists (
          select 1 from ${runs} t
          where t.channel_id = c.id and t.status <> 'running' and r.read_at is not null and t.ended_at > r.read_at
        )
      ) as unread
    from ${channels} c
    left join ${chatReads} r on r.channel_id = c.id and r.user_id = ${memberId}
    ${chatId === undefined ? sql`` : sql`where c.id = ${chatId}`}
  `);
  return new Map(
    rows.map((row) => [
      row.chat_id,
      {
        ...(row.read_at !== null && { readAt: new Date(row.read_at).getTime() }),
        unread: row.unread,
      },
    ]),
  );
}

/**
 * 把一个成员在一条对话里读到 `messageId` 那条（含），只往后推。调用方先确认对话存在、消息在这个对话里。
 * 并发的两次标记由 upsert 的条件保证结果是较晚的那个。
 * @returns 标记之后这个成员在这条对话上的未读状态
 */
export async function markRead(
  db: Db,
  memberId: string,
  chatId: string,
  messageId: string,
): Promise<ReadState> {
  await db.execute(sql`
    insert into ${chatReads} (user_id, channel_id, message_id, read_at)
    select ${memberId}, ${chatId}, ${messageId}, max(
      case when t.id is not null and t.status <> 'running' and t.ended_at is not null then t.ended_at else m.created_at end
    )
    from ${messages} m
    left join ${runs} t on t.id = m.run_id
    join ${messages} target on target.id = ${messageId}
    where m.channel_id = ${chatId} and (m.created_at, m.id) <= (target.created_at, target.id)
    on conflict (user_id, channel_id) do update
      set read_at = excluded.read_at, message_id = excluded.message_id
      where ${chatReads}.read_at < excluded.read_at
  `);
  return (await readStates(db, memberId, chatId)).get(chatId) ?? { unread: false };
}

/** 标记已读的接口，挂在 `/api` 下。 */
export function readsApi({ db, events, runs: allRuns }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.post("/chats/:id/read", async (c) => {
    const member = currentMember(c);
    const chatId = c.req.param("id");
    const body = await jsonBody(c);
    const [chat] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(eq(channels.id, chatId));
    if (!chat) throw new HttpError(404, "没有这个对话");
    if (typeof body.messageId !== "string" || body.messageId === "")
      throw new HttpError(400, "messageId 要是这个对话里一条消息的 id");
    const [message] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, body.messageId), eq(messages.channelId, chatId)));
    if (!message) throw new HttpError(400, "messageId 不是这个对话里的消息");
    await allRuns.settled();
    const state = await markRead(db, member.id, chatId, message.id);
    publishRead(events, member.id, chatId, state);
    return c.json(state satisfies ReadState);
  });

  return api;
}

/** 把一条对话新的未读状态发给这个成员的全部连接。还从没读过（没有 `readAt`）时不发：`read` 事件的 `readAt` 必须有值。 */
export function publishRead(
  events: ApiDeps["events"],
  memberId: string,
  chatId: string,
  state: ReadState,
): void {
  if (state.readAt === undefined) return;
  events.publishToMember(memberId, {
    type: "read",
    chatId,
    readAt: state.readAt,
    unread: state.unread,
  });
}
