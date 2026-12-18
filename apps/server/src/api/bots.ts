/**
 * Bot 的接口（PRD N-3、N-4）：`GET /bots` 列表、`POST /bots` 新建、`PATCH /bots/:id` 编辑、`DELETE /bots/:id` 删除。
 *
 * - 名称全团队唯一、不区分大小写，由数据库的唯一索引（`lower(name)`）判定：写入被拒绝就是重名，不另外先查一遍，
 *   两个人同时用同一个名字时也只有一个成功。
 * - 名称 1～40 个字符，写在一行里，不能有 `@`（群聊里用 `@名称` 指定 Bot）；职责说明最多 20000 个字符，可以为空。
 * - `model` 要是已接入的 provider 的模型；不写（新建）或写 `null`（编辑）就是用团队的默认模型，数据库里存空。
 *   只在请求体里带了 `model` 时检查：选好之后它的 provider 被退出了，Bot 的模型不变，改名、改职责说明不受影响。
 * - 新建时在同一个事务里建好它自己的对话。删除时先停掉它执行中的任务并等它们的回复存完，对话、任务、例行任务由外键级联删除，
 *   它在群聊里说过的话留着（那些消息不再有对应的任务）。
 * - `running` 来自 hub，Bot 记忆由 `persist.ts` 在任务结束时写入，接口只读。
 * - `machineId` 可以没有（D1）：新建时不写就是「先不安排」。
 *   shortcut: D1 在 `PATCH` 里接上换机器和取消安排（`UpdateBotBody.machineId`），现在这个字段被忽略。
 */
import type { Bot, CreateBotBody, Ok, UpdateBotBody } from "@minibot/protocol/api";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db.ts";
import type { Hub } from "../hub.ts";
import type { Models } from "../llm.ts";
import { bots, channels } from "../schema.ts";
import {
  type ApiDeps,
  type ApiEnv,
  HttpError,
  jsonBody,
  modelRef,
  pgErrorCode,
  text,
} from "./http.ts";

const NAME_MAX = 40;
const PROMPT_MAX = 20_000;

function botName(body: Record<string, unknown>): string {
  const name = text(body, "name", "名称", { max: NAME_MAX });
  if (/[@\p{Cc}]/u.test(name)) throw new HttpError(400, "名称要写在一行里，不能有 @");
  return name;
}

const botPrompt = (body: Record<string, unknown>): string =>
  text(body, "prompt", "职责说明", { min: 0, max: PROMPT_MAX });

async function parseCreate(body: Record<string, unknown>, models: Models): Promise<CreateBotBody> {
  if (body.machineId !== undefined && (typeof body.machineId !== "string" || body.machineId === ""))
    throw new HttpError(400, "机器要写成机器的 id，不安排机器时不写这个字段");
  return {
    ...(body.machineId !== undefined && { machineId: body.machineId }),
    name: botName(body),
    prompt: botPrompt(body),
    ...(body.model !== undefined && { model: await modelRef(models, body.model) }),
  };
}

async function parseUpdate(body: Record<string, unknown>, models: Models): Promise<UpdateBotBody> {
  return {
    ...(body.name !== undefined && { name: botName(body) }),
    ...(body.prompt !== undefined && { prompt: botPrompt(body) }),
    ...(body.model !== undefined && {
      model: body.model === null ? null : await modelRef(models, body.model),
    }),
  };
}

// 写入被数据库拒绝时，换成给用户看的原因；别的错原样抛出。
function rejected(error: unknown, name: string | undefined): never {
  const code = pgErrorCode(error);
  if (code === "23505") throw new HttpError(409, `已经有一个叫「${name}」的 Bot 了，换一个名称`);
  if (code === "23503") throw new HttpError(404, "没有这台机器");
  throw error;
}

async function listBots(db: Db, hub: Hub): Promise<Bot[]> {
  const rows = await db
    .select({ bot: bots, chatId: channels.id })
    .from(bots)
    .innerJoin(channels, eq(channels.botId, bots.id))
    .orderBy(asc(bots.createdAt), asc(bots.id));
  const running = new Set(hub.running().map((job) => job.botId));
  return rows.map(({ bot, chatId }) => ({
    id: bot.id,
    name: bot.name,
    ...(bot.machineId !== null && { machineId: bot.machineId }),
    prompt: bot.prompt,
    ...(bot.model !== null && { model: bot.model }),
    chatId,
    memory: bot.memory,
    ...(bot.memoryUpdatedAt && { memoryUpdatedAt: bot.memoryUpdatedAt.getTime() }),
    running: running.has(bot.id),
  }));
}

/** Bot 的四个接口，挂在 `/api` 下。 */
export function botsApi({ db, hub, models, events, runs }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  async function botById(id: string): Promise<Bot> {
    const bot = (await listBots(db, hub)).find((b) => b.id === id);
    if (!bot) throw new HttpError(404, "没有这个 Bot");
    return bot;
  }

  api.get("/bots", async (c) => c.json((await listBots(db, hub)) satisfies Bot[]));

  api.post("/bots", async (c) => {
    const body = await parseCreate(await jsonBody(c), models);
    const id = await db
      .transaction(async (tx) => {
        const [bot] = await tx
          .insert(bots)
          .values({
            name: body.name,
            machineId: body.machineId,
            prompt: body.prompt,
            model: body.model,
          })
          .returning({ id: bots.id });
        await tx.insert(channels).values({ botId: bot!.id });
        return bot!.id;
      })
      .catch((error: unknown) => rejected(error, body.name));
    events.publish({ type: "changed", resource: "bots" });
    events.publish({ type: "changed", resource: "chats" });
    return c.json((await botById(id)) satisfies Bot);
  });

  api.patch("/bots/:id", async (c) => {
    const id = c.req.param("id");
    const body = await parseUpdate(await jsonBody(c), models);
    // 一个字段都没写时不更新（空的 `set` 是一条不合法的 SQL），直接返回现在的样子。
    if (Object.keys(body).length > 0) {
      const updated = await db
        .update(bots)
        .set(body)
        .where(eq(bots.id, id))
        .returning({ id: bots.id })
        .catch((error: unknown) => rejected(error, body.name));
      if (updated.length === 0) throw new HttpError(404, "没有这个 Bot");
      events.publish({ type: "changed", resource: "bots" });
    }
    return c.json((await botById(id)) satisfies Bot);
  });

  api.delete("/bots/:id", async (c) => {
    const id = c.req.param("id");
    const [bot] = await db.select({ id: bots.id }).from(bots).where(eq(bots.id, id));
    if (!bot) throw new HttpError(404, "没有这个 Bot");
    hub.stopBot(id);
    await runs.settled();
    await db.delete(bots).where(eq(bots.id, id));
    events.publish({ type: "changed", resource: "bots" });
    events.publish({ type: "changed", resource: "chats" });
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
