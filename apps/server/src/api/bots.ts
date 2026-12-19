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
 * - 头像（`avatar`）只在新建时选，形状和颜色都要是网页认得的值；不写就存空，网页按 id 算。
 * - `thinking`（思考强度）只认 `THINKING_LEVELS` 的四档。不看它选的模型支不支持思考：不支持时值照旧存下，
 *   由 `runs.ts` 在下发任务时决定带不带。
 * - `running` 来自 hub，Bot 记忆由 `persist.ts` 在任务结束时写入，接口只读。
 * - `machineId` 可以没有（D1）：新建时不写就是「先不安排」；`PATCH` 里写别的机器是换机器，写 `null` 是取消安排。
 * - 换机器排在 `runs.ts` 的派发队列里执行（`runs.exclusive`）：判断「它有没有正在执行的任务」和改 `machine_id` 之间，
 *   不会有消息按旧的机器开出任务；在这之后排到的消息按新的机器处理。有任务在执行时 409，请求里别的字段也不改。
 *   换成功后在它自己的对话里替它发一条只有 `machine-changed` 一段的消息，不唤醒它。写的机器和现在的一样时不算换，不发这一行。
 *   会话的接续在 `runs.ts` 里按「Bot + 会话 + 机器」判断，这里不用管。
 */
import { isThinking, type Thinking } from "@minibot/protocol";
import type {
  Bot,
  BotAvatarLook,
  CreateBotBody,
  Message,
  Ok,
  Part,
  UpdateBotBody,
} from "@minibot/protocol/api";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { type Db, pgErrorCode } from "#core/db/client.ts";
import type { Hub } from "#core/hub/hub.ts";
import type { Models } from "#core/llm/llm.ts";
import { bots, channels, machines, messages } from "#core/db/schema/index.ts";
import { type ApiDeps, modelRef, text } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";

const NAME_MAX = 40;
const PROMPT_MAX = 20_000;

function botName(body: Record<string, unknown>): string {
  const name = text(body, "name", "名称", { max: NAME_MAX });
  if (/[@\p{Cc}]/u.test(name)) throw new HttpError(400, "名称要写在一行里，不能有 @");
  return name;
}

const botPrompt = (body: Record<string, unknown>): string =>
  text(body, "prompt", "职责说明", { min: 0, max: PROMPT_MAX });

const AVATAR_SHAPES: readonly BotAvatarLook["shape"][] = [
  "round",
  "squircle",
  "pill",
  "cloud",
  "gear",
  "pebble",
];

function botAvatar(value: unknown): BotAvatarLook {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const shape = AVATAR_SHAPES.find((s) => s === v.shape);
  const color = v.color;
  if (!shape || typeof color !== "number" || !Number.isInteger(color) || color < 1 || color > 6)
    throw new HttpError(400, "头像要写成 { shape, color }：shape 是六种形状之一，color 是 1 到 6");
  return { shape, color: color as BotAvatarLook["color"] };
}

async function parseCreate(body: Record<string, unknown>, models: Models): Promise<CreateBotBody> {
  if (body.machineId !== undefined && (typeof body.machineId !== "string" || body.machineId === ""))
    throw new HttpError(400, "机器要写成机器的 id，不安排机器时不写这个字段");
  return {
    ...(body.machineId !== undefined && { machineId: body.machineId }),
    name: botName(body),
    prompt: botPrompt(body),
    ...(body.model !== undefined && { model: await modelRef(models, body.model) }),
    ...(body.avatar !== undefined && { avatar: botAvatar(body.avatar) }),
  };
}

function thinkingLevel(value: unknown): Thinking {
  if (!isThinking(value)) throw new HttpError(400, "思考强度只能是 off、low、medium、high 之一");
  return value;
}

async function parseUpdate(body: Record<string, unknown>, models: Models): Promise<UpdateBotBody> {
  const { machineId } = body;
  if (
    machineId !== undefined &&
    machineId !== null &&
    (typeof machineId !== "string" || machineId === "")
  )
    throw new HttpError(400, "机器要写成机器的 id，取消安排时写 null");
  return {
    ...(machineId !== undefined && { machineId }),
    ...(body.name !== undefined && { name: botName(body) }),
    ...(body.prompt !== undefined && { prompt: botPrompt(body) }),
    ...(body.model !== undefined && {
      model: body.model === null ? null : await modelRef(models, body.model),
    }),
    ...(body.thinking !== undefined && { thinking: thinkingLevel(body.thinking) }),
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
    // 两列只由新建时写入，写之前校验过，这里直接当成对应的类型。
    ...(bot.avatarShape !== null &&
      bot.avatarColor !== null && {
        avatar: {
          shape: bot.avatarShape as BotAvatarLook["shape"],
          color: bot.avatarColor as BotAvatarLook["color"],
        },
      }),
    ...(bot.machineId !== null && { machineId: bot.machineId }),
    prompt: bot.prompt,
    ...(bot.model !== null && { model: bot.model }),
    thinking: bot.thinking,
    chatId,
    memory: bot.memory,
    ...(bot.memoryUpdatedAt && { memoryUpdatedAt: bot.memoryUpdatedAt.getTime() }),
    running: running.has(bot.id),
  }));
}

/** Bot 的四个接口，挂在 `/api` 下。 */
export function botsApi({ db, hub, models, events, runs, connections }: ApiDeps) {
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
            avatarShape: body.avatar?.shape,
            avatarColor: body.avatar?.color,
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
    const memberId = currentMember(c).id;
    const body = await parseUpdate(await jsonBody(c), models);
    const result = await runs.exclusive(async () => {
      const [current] = await db
        .select({ machineId: bots.machineId, chatId: channels.id })
        .from(bots)
        .innerJoin(channels, eq(channels.botId, bots.id))
        .where(eq(bots.id, id));
      if (!current) throw new HttpError(404, "没有这个 Bot");
      const { machineId, ...rest } = body;
      const moving = machineId !== undefined && machineId !== current.machineId;
      if (moving && hub.running().some((job) => job.botId === id))
        throw new HttpError(409, "它正在执行任务，等它做完或者先停止，再换机器");
      let machine: string | undefined;
      if (moving && machineId !== null) {
        const [row] = await db
          .select({ name: machines.name })
          .from(machines)
          .where(eq(machines.id, machineId));
        if (!row) throw new HttpError(404, "没有这台机器");
        machine = row.name;
      }
      const set = moving ? { ...rest, machineId } : rest;
      // 一个字段都没写时不更新（空的 `set` 是一条不合法的 SQL）。
      if (Object.keys(set).length === 0) return { changed: false };
      const note = await db
        .transaction(async (tx) => {
          const updated = await tx
            .update(bots)
            .set(set)
            .where(eq(bots.id, id))
            .returning({ id: bots.id });
          if (updated.length === 0) throw new HttpError(404, "没有这个 Bot");
          if (!moving) return undefined;
          const part: Part = {
            kind: "machine-changed",
            memberId,
            ...(machine !== undefined && { machine }),
          };
          const [row] = await tx
            .insert(messages)
            .values({ channelId: current.chatId, authorKind: "bot", authorId: id, parts: [part] })
            .returning();
          return row!;
        })
        .catch((error: unknown) => rejected(error, body.name));
      return { changed: true, note };
    });
    if (result.changed) events.publish({ type: "changed", resource: "bots" });
    if (result.note) {
      const message: Message = {
        id: result.note.id,
        chatId: result.note.channelId,
        author: { kind: "bot", id },
        createdAt: result.note.createdAt.getTime(),
        parts: result.note.parts,
      };
      events.publish({ type: "message", message });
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
    // 它自己的连接和凭证已经被级联删掉，进程里的连接也断开（D5）。
    await connections.prune();
    events.publish({ type: "changed", resource: "bots" });
    events.publish({ type: "changed", resource: "chats" });
    // 它自己的技能随 Bot 一起删了（外键级联），看板的「技能」要重新取（D4）。
    events.publish({ type: "changed", resource: "skills" });
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
