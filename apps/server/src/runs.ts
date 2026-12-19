/**
 * 消息和任务（PRD 4.3、6.4）：存下一条消息，找出要唤醒的 Bot，给每个 Bot 开一次任务或把消息作为插话交给它正在执行的任务；
 * 任务执行中把 hub 报上来的回复变化推给网页，结束时把回复和任务状态写进 `messages` 和 `runs` 表。
 * 取消息（`page`）、停止任务（`stop`）、server 启动时收拾上次没结束的任务（`recover`）也在这里。文字怎么拼在 `prompt.ts`。
 *
 * 唤醒一个 Bot 的五种结果，按这个顺序判断：没有机器（D1）或机器离线，替它发一条只有 `notice` 的消息；它正在这个对话的同一段上下文里执行，
 * 消息作为插话交给那次任务，不产生新的回复；没有可用的模型，同样发一条 `notice`；否则开始一次任务。
 * 开始任务时先在一个事务里写好 `runs` 行和一条 `parts` 为空的回复，发 `message` 事件，再下发给 runner，
 * 这样网页先知道有这条回复，之后才收到它的内容。
 *
 * 几个不明显的选择：
 * - 派发一条一条来（`dispatch` 排队）：两条消息同时到时，后一条能看到前一条开出来的任务，于是算插话，
 *   不会给同一个 Bot 在同一段上下文里开出两个任务（runner 上它们会同时写一个会话文件）。
 * - 执行中的回复以内存里的为准（`live`），取消息时用它盖过数据库里的。执行中每隔 `FLUSH_MS` 把写完的段落存一次库
 *   （文字增量不存），为的是 server 异常退出后还留着已经输出的部分；任务结束时再整份写一次。
 * - 任务结束后先发 `run` 事件再写库，写完才从 `live` 里删掉，所以这中间取消息看到的也是最终内容。
 * - 写库排成一条队列，和 `persist.ts` 一样：hub 的回调里不等数据库，同一个任务的几次写入按先后执行。
 *   结束时那一次写失败的话，退一步只写任务状态，不让它在库里一直是 `running`。
 * - 失联（PRD 6.5）不落库：任务在库里和 hub 里都还是 `running`，只是给网页的状态按机器是否在线换成 `lost`；
 *   机器断开、连上时各发一次 `run` 事件。
 * - 任务失败时在回复最后加一段 `notice` 写明原因：接口里的 `Run` 没有错误信息这个字段，原因只有放在回复里网页才看得到。
 * - 「一段上下文」是「Bot + 会话 id + 机器」（D1）：会话文件存在机器上，Bot 换了机器，新机器上没有它。所以找它上一次发言时
 *   只认在它现在这台机器上执行的任务；在别的机器上的回复（同一个会话 id）当作背景带上，这样换回原来的机器时，
 *   接着用那里的会话也不会漏掉中间在别处发生的事。换机器的那条事件行（`machine-changed`）也作为背景带上。
 */
import { randomUUID } from "node:crypto";
import type { Job, JobAttachment } from "@minibot/protocol";
import type {
  Author,
  FileRef,
  Message,
  MessagePage,
  Part,
  Run,
  RunStatus,
} from "@minibot/protocol/api";
import { and, desc, eq, inArray, isNull, notInArray, or, type SQL, sql } from "drizzle-orm";
import {
  attach,
  attachmentNote,
  attachmentsOf,
  grantAttachments,
  jobAttachments,
} from "./attachments.ts";
import type { Db } from "#core/db/client.ts";
import type { Events } from "#core/ws/events.ts";
import { type Hub, type JobState, type PartChange, storable } from "#core/hub/hub.ts";
import { findJobModel, modelProblem, type Models } from "#core/llm/llm.ts";
import {
  buildPrompt,
  findMentions,
  noMachineNotice,
  noModelNotice,
  offlineNotice,
  replyText,
  type Spoken,
  steerText,
  unusableModelNotice,
} from "./prompt.ts";
import { bots, channels, machines, messages, runs, users } from "#core/db/schema/index.ts";
import { readSettings } from "./settings.ts";

// Bot 在一段新的上下文里第一次被唤醒时，带上对话里最近的这么多条消息作为背景（和 PRD R-5 给例行任务的交接一样多）。
const FIRST_WAKE_MESSAGES = 20;

// Bot 上次发言之后的新消息最多带这么多条，更早的不带：它需要时可以让成员说明。
const NEW_MESSAGES_MAX = 50;

// 别的 Bot 在这个 Bot 上次被唤醒时还没做完、之后才做完的回复，最多往回找这么多条。
const LATE_REPLIES_MAX = 10;
// 执行中的回复每隔这么久存一次库。
const FLUSH_MS = 2000;
const RESTART_ERROR = "server 重启，任务中断";

type MessageRow = typeof messages.$inferSelect;
type RunRow = typeof runs.$inferSelect;
type ChatRow = typeof channels.$inferSelect;
type BotRow = Pick<
  typeof bots.$inferSelect,
  "id" | "name" | "machineId" | "prompt" | "model" | "thinking" | "memory"
>;

// 一次还没落库完的任务。`job` 是 hub 里的那个对象，回复和状态从它身上读；`endedAt` 有值表示已经结束、正等着写库。
type Live = {
  id: string;
  messageId: string;
  chatId: string;
  botId: string;
  machineId: string;
  fireId: string | null;
  startedAt: Date;
  job: JobState;
  endedAt?: Date;
  flush?: NodeJS.Timeout | undefined;
};

/**
 * `dispatch` 的参数。`sessionId`、`steer`、`handoff` 三项只对「作者指定的 Bot」生效：作者是成员时是被唤醒的每一个 Bot，
 * 作者是例行任务时只是它所属的那个 Bot；例行任务的指令里另外 `@` 到的 Bot 和被成员 `@` 时一样，用对话的 id 作会话、允许插话、没有交接。
 */
export type DispatchInput = {
  chatId: string;
  /** 谁发的：成员，或例行任务（这时它所属的 Bot 一定被唤醒，不用在文字里 `@`）。 */
  author: Exclude<Author, { kind: "bot" }>;
  text: string;
  /** 例行任务的触发标记：这条消息、被唤醒的 Bot 的回复和任务都带着它。 */
  fireId?: string;
  /** 任务接着哪段上下文。不写就是对话的 id：每个 Bot 在每个对话里固定是一段。例行任务每次触发传一个新的 id（PRD R-5）。 */
  sessionId?: string;
  /**
   * Bot 正在同一个对话、同一段上下文里执行时，这条消息是否作为插话交给那次任务。默认是。
   * 写 `false` 时一定开一个新任务，这时 `sessionId` 要是一个新的 id，否则两个任务会同时写同一个会话文件。
   */
  steer?: boolean;
  /** 放在提示词最前面的交接内容，如这条例行任务上一次运行的结果。对话里最近的消息不用放进来，会自动带上。 */
  handoff?: string;
  /**
   * 群聊里在哪段文字中找 `@`，不写就是 `text`。webhook 触发时 `text` 后面附着调用方发来的内容，
   * 只在指令里找，免得请求里碰巧写了 `@Bot名` 就唤醒别的 Bot。
   */
  mentionsIn?: string;
  /**
   * D7：成员这条消息带的附件，`POST /api/uploads` 得到的文件 id，按显示的顺序。调用方已经用 `checkAttachments` 校验过；
   * 和消息存在同一个事务里，期间被别的消息抢先用掉或者被清掉时整条消息不存，抛出数据库的错（`23505` / `23503`）。
   */
  attachments?: readonly string[];
};

/**
 * 一个 Bot 被唤醒的结果。`started` 是开始了一次任务，`steered` 是作为插话交给了正在执行的任务（没有新的回复），
 * `no-machine`、`offline`、`no-model` 是没执行、替它发了一条提示，`failed` 是 server 自己出了错（原因在日志里）。
 * `messageId` 是这次产生的回复，`steered` 时没有；`runId` 只有 `started` 才有。
 */
export type Woken = {
  botId: string;
  outcome: "started" | "steered" | "no-machine" | "offline" | "no-model" | "failed";
  messageId?: string;
  runId?: string;
};

/** `dispatch` 的结果：存下来的那条消息，和每个被唤醒的 Bot 各自的结果（按唤醒的先后）。 */
export type Dispatched = { message: Message; woken: Woken[] };

/** 一次已经结束并且写完库的任务，`onEnded` 的监听函数收到它。 */
export type EndedRun = {
  id: string;
  chatId: string;
  botId: string;
  messageId: string;
  fireId?: string;
  status: Exclude<RunStatus, "running" | "lost">;
};

/**
 * 数据库里的任务状态在接口里怎么显示：还是 `running`、而它所在的机器不在线时是「失联」（`lost`），其余原样。
 * @param online 任务所在的机器现在是否在线
 */
export function shownStatus(status: Exclude<RunStatus, "lost">, online: boolean): RunStatus {
  return status === "running" && !online ? "lost" : status;
}

function authorOf(row: MessageRow): Author {
  if (row.authorKind === "routine")
    return {
      kind: "routine",
      id: row.routineId ?? "",
      botId: row.authorId,
      name: row.routineName ?? "",
      via: row.routineVia ?? "manual",
    };
  return { kind: row.authorKind, id: row.authorId };
}

const plainText = (parts: readonly Part[]) =>
  parts.map((part) => (part.kind === "text" ? part.text : "")).join("");

// 消息的第一段是哪一种，在 SQL 里判断。
const kindIs = (kind: string): SQL => sql`${messages.parts}->0->>'kind' = ${kind}`;

// 换机器的事件行：server 替 Bot 发的、没有任务的消息里唯一的一段（D1）。
const isMachineChange = (parts: readonly Part[]) =>
  parts.length === 1 && parts[0]!.kind === "machine-changed";

// 「这条消息排在 id 为 `id` 的那条之前（之后）」。在 SQL 里比较，不把时间取到 JS 里：
// 数据库的时间精确到微秒，`Date` 只到毫秒，取出来再比会把同一毫秒里的消息排错。
const position = (op: "<" | ">", id: string): SQL =>
  sql`(${messages.createdAt}, ${messages.id}) ${sql.raw(op)} (select c.created_at, c.id from ${messages} c where c.id = ${id})`;

// 要入库的回复：末尾那段还没写完的文字不算。
const settledParts = (job: JobState) => (job.partial ? job.parts.slice(0, -1) : [...job.parts]);

// 给模型看的称呼。`reader` 是读这段提示词的 Bot；`run` 是这条回复的任务，`machineId` 是 reader 现在所在的机器。
function whoSaid(
  row: MessageRow,
  names: Map<string, string>,
  allBots: BotRow[],
  reader: BotRow,
  run?: { sessionId: string; machineId: string | null } | null,
  here?: { sessionId: string; machineId: string },
) {
  if (row.authorKind === "member") return `成员 ${names.get(row.authorId) ?? "（已删除的成员）"}`;
  if (row.authorKind === "routine") {
    // 例行任务的消息记着它属于哪个 Bot（`authorId`）。
    if (row.authorId === reader.id) return `你的例行任务「${row.routineName ?? ""}」`;
    const owner = allBots.find((bot) => bot.id === row.authorId)?.name ?? "（已删除的 Bot）";
    return `Bot ${owner} 的例行任务「${row.routineName ?? ""}」`;
  }
  if (row.authorId === reader.id) {
    if (!run) return "server 的记录";
    if (here && run.sessionId === here.sessionId && run.machineId !== here.machineId)
      return "你自己（在另一台机器上的回复）";
    return "你自己（在另一段上下文里的回复，比如例行任务触发的那次）";
  }
  return `Bot ${allBots.find((bot) => bot.id === row.authorId)?.name ?? "（已删除的 Bot）"}`;
}

/** 消息和任务，见 `createRuns`。 */
export type Runs = ReturnType<typeof createRuns>;

/**
 * 创建消息和任务这一层。一个 server 进程只建一个，放在 `ApiDeps.runs` 里。它自己往 `hub` 上登记回调（`hub.listen`），
 * 不用在 `createHub` 时传；只管经它的 `dispatch` 开出来的任务，直接调用 `hub.startJob` 开的任务它不过问。
 * @param deps `events` 用来发 `message`、`part.delta`、`part`、`run` 和 `changed` 事件；`models` 用来查 Bot 选的模型；
 *   `jobContext` 取一次任务里由各条功能提供的字段（`app.ts` 交进来的 `job-context.ts`），开始任务时调用一次，出错时这个 Bot 按「server 出错了，未执行」处理
 */
export function createRuns(deps: {
  db: Db;
  hub: Hub;
  models: Models;
  events: Events;
  jobContext: (input: {
    bot: { id: string; memory: string };
    triggerId: string;
  }) => Promise<Pick<Job, "botMemory" | "skills" | "mcpTools" | "attachments">>;
}) {
  const { db, hub, models, events, jobContext } = deps;
  const live = new Map<string, Live>();
  const endListeners: ((run: EndedRun) => void)[] = [];

  let tail: Promise<void> = Promise.resolve();
  const enqueue = (what: string, work: () => Promise<void>) => {
    tail = tail.then(work).catch((error: unknown) => console.error(`${what}失败：`, error));
  };
  // 派发的队列：一次只处理一条消息。
  let turn: Promise<unknown> = Promise.resolve();
  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const result = turn.then(work);
    turn = result.catch(() => {});
    return result;
  }

  function liveRun(run: Live): Run {
    return {
      id: run.id,
      status: shownStatus(run.job.status, hub.isOnline(run.machineId)),
      startedAt: run.startedAt.getTime(),
      ...(run.endedAt && { endedAt: run.endedAt.getTime() }),
    };
  }

  // 数据库里的一行消息（和它的任务）变成接口里的 `Message`；任务还在 `live` 里时，回复和状态用内存里的。
  // `attached` 是这条消息的附件（D7），由调用方查好传进来。
  function present(row: MessageRow, run: RunRow | null, attached?: FileRef[]): Message {
    const current = run ? live.get(run.id) : undefined;
    return {
      id: row.id,
      chatId: row.channelId,
      ...(row.fireId !== null && { fireId: row.fireId }),
      author: authorOf(row),
      createdAt: row.createdAt.getTime(),
      parts: current ? [...current.job.parts] : row.parts,
      ...(attached && attached.length > 0 && { attachments: attached }),
      ...(run && {
        run: current
          ? liveRun(current)
          : {
              id: run.id,
              status: run.status,
              startedAt: run.startedAt.getTime(),
              ...(run.endedAt && { endedAt: run.endedAt.getTime() }),
            },
      }),
    };
  }

  const publishRun = (run: Live) =>
    events.publish({
      type: "run",
      chatId: run.chatId,
      messageId: run.messageId,
      botId: run.botId,
      run: liveRun(run),
    });

  function onPart(job: JobState, change: PartChange) {
    const run = live.get(job.id);
    if (!run) return;
    const at = { chatId: run.chatId, messageId: run.messageId, index: change.index };
    if ("delta" in change) return events.publish({ type: "part.delta", ...at, text: change.delta });
    events.publish({ type: "part", ...at, part: change.part });
    if (run.flush) return;
    run.flush = setTimeout(() => {
      run.flush = undefined;
      enqueue(`保存任务 ${run.id} 执行中的回复`, async () => {
        // 排到的时候任务已经结束的话，结束时那一次会写最终内容，这里不用再写。
        if (run.endedAt) return;
        await db
          .update(messages)
          .set({ parts: settledParts(job) })
          .where(eq(messages.id, run.messageId));
      });
    }, FLUSH_MS);
    // 只剩这个定时器时不拦着进程退出。
    run.flush.unref();
  }

  async function saveEnded(run: Live) {
    const { job } = run;
    const ended = {
      status: job.status,
      error: job.error === undefined ? null : job.error.replaceAll("\0", ""),
      endedAt: run.endedAt,
      inputTokens: job.usage.input,
      outputTokens: job.usage.output,
      cacheReadTokens: job.usage.cacheRead,
      cacheWriteTokens: job.usage.cacheWrite,
    };
    try {
      // Bot 或机器已经被删时这两行可能都不在了（级联删除），更新不到任何行，不算出错。
      await db.transaction(async (tx) => {
        await tx.update(messages).set({ parts: job.parts }).where(eq(messages.id, run.messageId));
        await tx.update(runs).set(ended).where(eq(runs.id, run.id));
      });
    } catch (error) {
      console.error(`保存任务 ${run.id} 的回复失败，只保存它的状态：`, error);
      await db.update(runs).set(ended).where(eq(runs.id, run.id));
    } finally {
      live.delete(run.id);
    }
    if (job.status === "running") return;
    const done: EndedRun = {
      id: run.id,
      chatId: run.chatId,
      botId: run.botId,
      messageId: run.messageId,
      ...(run.fireId !== null && { fireId: run.fireId }),
      status: job.status,
    };
    for (const listener of endListeners)
      try {
        listener(done);
      } catch (error) {
        console.error("任务结束的监听函数出错：", error);
      }
  }

  function onJobEnd(job: JobState) {
    const run = live.get(job.id);
    if (!run || run.endedAt) return;
    clearTimeout(run.flush);
    run.endedAt = new Date();
    if (job.status === "failed") {
      const part: Part = {
        kind: "notice",
        text: storable(job.error ? `任务失败：${job.error}` : "任务失败。"),
      };
      job.parts.push(part);
      events.publish({
        type: "part",
        chatId: run.chatId,
        messageId: run.messageId,
        index: job.parts.length - 1,
        part,
      });
    }
    publishRun(run);
    events.publish({ type: "changed", resource: "machines" });
    if (!hub.running().some((other) => other.botId === run.botId))
      events.publish({ type: "changed", resource: "bots" });
    enqueue(`保存任务 ${run.id} 的结果`, () => saveEnded(run));
  }

  // 机器断开或连上：它上面还在执行的任务，给网页的状态在 `lost` 和 `running` 之间变。
  function onMachine(machineId: string) {
    let any = false;
    for (const run of live.values()) {
      if (run.machineId !== machineId || run.endedAt) continue;
      publishRun(run);
      any = true;
    }
    // 机器列表里「最近一次任务」的状态跟着变。
    if (any) events.publish({ type: "changed", resource: "machines" });
  }

  hub.listen({
    onPart,
    onJobEnd,
    onConnect: (hello) => onMachine(hello.machineId),
    onDisconnect: onMachine,
  });

  // 替 Bot 发一条只有一段 `notice` 的消息。
  async function say(chatId: string, botId: string, fireId: string | undefined, text: string) {
    const [row] = await db
      .insert(messages)
      .values({
        channelId: chatId,
        authorKind: "bot",
        authorId: botId,
        fireId,
        parts: [{ kind: "notice", text }],
      })
      .returning();
    const message = present(row!, null);
    events.publish({ type: "message", message });
    return message;
  }

  type Wake = {
    chat: ChatRow;
    allBots: BotRow[];
    trigger: MessageRow;
    input: DispatchInput;
    text: string;
    timezone: string;
    teamMemory: string;
    defaultModel: string | null;
    /** 这条消息的附件，插话时交给 runner；开始任务时由 `jobContext` 另外查。 */
    attachments: JobAttachment[];
  };

  // 这个对话里、这次的消息之前，这个 Bot 在 `sessionId` 这段上下文里还没读过的消息。`machineId` 是它现在所在的机器。
  async function background(wake: Wake, bot: BotRow, sessionId: string, machineId: string) {
    const { chat, trigger, allBots } = wake;
    const inChat = eq(messages.channelId, chat.id);
    const newestFirst = [desc(messages.createdAt), desc(messages.id)];
    const byBot = and(inChat, eq(messages.authorKind, "bot"), eq(messages.authorId, bot.id));
    // 它在这段上下文里的上一条回复：只认在现在这台机器上执行的任务，会话文件在那台机器上（见本文件开头）。
    // 那之前的消息，上一次任务的提示词里已经带过了。
    const [lastHere] = await db
      .select({ id: messages.id, endedAt: runs.endedAt })
      .from(messages)
      .innerJoin(runs, eq(runs.id, messages.runId))
      .where(and(byBot, eq(runs.sessionId, sessionId), eq(runs.machineId, machineId)))
      .orderBy(...newestFirst)
      .limit(1);
    // 对话本身那段上下文里，替它发的提示（机器离线、没有模型）也算：提示里写了「未执行」，那之前的消息成员要重新发。
    // 有上一条回复时只看那之后的提示。在这台机器上还没有过任务、而它换过机器（在别的机器上有过这段上下文的任务，或者有换机器的事件行）时
    // 不看提示：这台机器上没有会话文件，要按一段新的上下文带上最近的消息。例行任务每次用新的会话，不受这些提示影响。
    const moved =
      !lastHere &&
      (
        await db
          .select({ id: messages.id })
          .from(messages)
          .leftJoin(runs, eq(runs.id, messages.runId))
          .where(
            and(
              byBot,
              or(
                and(isNull(messages.runId), kindIs("machine-changed")),
                and(
                  eq(runs.sessionId, sessionId),
                  sql`${runs.machineId} is distinct from ${machineId}`,
                ),
              ),
            ),
          )
          .limit(1)
      ).length > 0;
    const [notice] =
      sessionId === chat.id && !moved
        ? await db
            .select({ id: messages.id })
            .from(messages)
            .where(
              and(
                byBot,
                isNull(messages.runId),
                kindIs("notice"),
                lastHere && position(">", lastHere.id),
              ),
            )
            .orderBy(...newestFirst)
            .limit(1)
        : [];
    const last = notice ? { id: notice.id, endedAt: null } : lastHere;
    const fresh = await db
      .select({ message: messages, run: runs })
      .from(messages)
      .leftJoin(runs, eq(runs.id, messages.runId))
      .where(and(inChat, position("<", trigger.id), last && position(">", last.id)))
      .orderBy(...newestFirst)
      .limit(last ? NEW_MESSAGES_MAX : FIRST_WAKE_MESSAGES);
    // 排在它上一条回复之前、但那时还没做完的回复（同一条消息 @ 了几个 Bot，各自的回复几乎同时建好）：上次没读到内容，这次补上。
    const late = last
      ? await db
          .select({ message: messages, run: runs })
          .from(messages)
          .innerJoin(runs, eq(runs.id, messages.runId))
          .where(
            and(
              inChat,
              position("<", last.id),
              sql`(${runs.endedAt} is null or ${runs.endedAt} > (select c.created_at from ${messages} c where c.id = ${last.id}))`,
            ),
          )
          .orderBy(...newestFirst)
          .limit(LATE_REPLIES_MAX)
      : [];

    const rows = [...late.toReversed(), ...fresh.toReversed()].filter(({ message, run }) => {
      if (message.authorKind === "bot") {
        if (message.authorId !== bot.id) return true;
        // 它自己的话：没有任务的是离线之类的提示，不带；server 替它发的、它自己不知道的事除外（D1 换机器的事件行、
        // D5 成员填了凭证）。同一段上下文里的它本来就记得；只留别的上下文里的（如例行任务的结果、在别的机器上的回复）。
        if (run === null)
          return (
            isMachineChange(message.parts) ||
            message.parts.some((part) => part.kind === "secret-filled")
          );
        return run.sessionId !== sessionId || run.machineId !== machineId;
      }
      // 它上一次任务执行期间发给它的消息已经作为插话交给它了，不再重复。
      const steered =
        last?.endedAt &&
        message.createdAt <= last.endedAt &&
        (chat.botId === bot.id || findMentions(plainText(message.parts), allBots).includes(bot.id));
      return !steered;
    });

    const fromMembers = rows.filter((row) => row.message.authorKind === "member");
    const names = await memberNames(
      rows.flatMap(({ message }) =>
        message.authorKind === "member"
          ? [message.authorId]
          : message.parts.flatMap((part) =>
              part.kind === "machine-changed" || part.kind === "secret-filled"
                ? [part.memberId]
                : [],
            ),
      ),
    );
    // 背景里的附件只写文件名，不下载（PRD C-12）。
    const attached = await attachmentsOf(
      db,
      fromMembers.map((row) => row.message.id),
    );
    const said: Spoken[] = [];
    const here = { sessionId, machineId };
    for (const { message, run } of rows) {
      const shown = present(message, run);
      const text =
        message.authorKind === "bot"
          ? replyText(shown.parts, shown.run?.status, (id) => names.get(id))
          : [plainText(shown.parts), attachmentNote(attached.get(message.id) ?? [])]
              .filter((piece) => piece.trim() !== "")
              .join("\n");
      if (text.trim() === "") continue;
      const who = whoSaid(message, names, allBots, bot, run, here);
      said.push({ who, at: shown.createdAt, text });
    }
    return { said, first: !last };
  }

  async function memberNames(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, [...new Set(ids)]));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  // 开始一次任务：写库、发 `message`、下发。`prompt` 已经拼好；`machineId` 是 Bot 现在所在的机器（调用方已确认在线）。
  async function start(
    wake: Wake,
    bot: BotRow,
    machineId: string,
    model: NonNullable<ReturnType<typeof findJobModel>>,
    sessionId: string,
    prompt: string,
  ): Promise<Woken> {
    const id = randomUUID();
    const fireId = wake.input.fireId ?? null;
    const context = await jobContext({ bot, triggerId: wake.trigger.id });
    const { run, message } = await db.transaction(async (tx) => {
      const [runRow] = await tx
        .insert(runs)
        .values({ id, channelId: wake.chat.id, sessionId, botId: bot.id, machineId, fireId })
        .returning();
      const [messageRow] = await tx
        .insert(messages)
        .values({
          channelId: wake.chat.id,
          authorKind: "bot",
          authorId: bot.id,
          fireId,
          runId: id,
          parts: [],
        })
        .returning();
      return { run: runRow!, message: messageRow! };
    });
    events.publish({ type: "message", message: present(message, run) });

    // 思考强度每次开任务时按 Bot 现在的设置取，所以改了之后从下一次任务开始生效。模型不支持思考时不带，Bot 存的值不动。
    const thinking = bot.thinking !== "off" && model.reasoning === true ? bot.thinking : undefined;
    const wasRunning = hub.running().some((job) => job.botId === bot.id);
    grantAttachments(hub, id, context.attachments);
    const [machine] = await db
      .select({ name: machines.name })
      .from(machines)
      .where(eq(machines.id, machineId));
    hub.startJob(
      {
        machineId,
        ...(machine && { machineName: machine.name }),
        sessionId,
        bot: { id: bot.id, name: bot.name, prompt: bot.prompt },
        model,
        ...(thinking && { thinking }),
        teamMemory: wake.teamMemory,
        ...context,
        prompt,
      },
      id,
    );
    // 从判断在线到这里，机器刚好断开了：任务没有发出去，按失败收尾。
    const job: JobState = hub.job(id) ?? {
      id,
      machineId,
      botId: bot.id,
      sessionId,
      status: "failed",
      error: "机器刚刚离线，任务没有发出去",
      parts: [],
      partial: false,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      seq: 0,
      token: "",
      mcpTools: new Map(),
    };
    live.set(id, {
      id,
      messageId: message.id,
      chatId: wake.chat.id,
      botId: bot.id,
      machineId,
      fireId,
      startedAt: run.startedAt,
      job,
    });
    if (job.status !== "running") onJobEnd(job);
    else {
      events.publish({ type: "changed", resource: "machines" });
      if (!wasRunning) events.publish({ type: "changed", resource: "bots" });
    }
    return { botId: bot.id, outcome: "started", messageId: message.id, runId: id };
  }

  async function wakeBot(wake: Wake, bot: BotRow): Promise<Woken> {
    const { chat, input, trigger } = wake;
    const { author } = input;
    // `sessionId`、`steer`、`handoff` 只对作者指定的 Bot 生效，见 `DispatchInput`。
    const chosen = author.kind === "member" || author.botId === bot.id;
    const sessionId = (chosen ? input.sessionId : undefined) ?? chat.id;
    const maySteer = chosen ? (input.steer ?? true) : true;

    const { machineId } = bot;
    if (!machineId) {
      const message = await say(chat.id, bot.id, input.fireId, noMachineNotice());
      return { botId: bot.id, outcome: "no-machine", messageId: message.id };
    }
    if (!hub.isOnline(machineId)) {
      const [machine] = await db
        .select({ lastSeenAt: machines.lastSeenAt })
        .from(machines)
        .where(eq(machines.id, machineId));
      const lastSeenAt = machine?.lastSeenAt.getTime() ?? Date.now();
      const notice = offlineNotice(lastSeenAt, Date.now(), wake.timezone);
      const message = await say(chat.id, bot.id, input.fireId, notice);
      return { botId: bot.id, outcome: "offline", messageId: message.id };
    }

    const names = await memberNames(author.kind === "member" ? [author.id] : []);
    const said: Spoken = {
      who: whoSaid(trigger, names, wake.allBots, bot),
      at: trigger.createdAt.getTime(),
      text: wake.text || (wake.attachments.length > 0 ? "（只发了附件，没有文字）" : ""),
    };
    if (maySteer) {
      const busy = [...live.values()].find(
        (run) =>
          run.botId === bot.id &&
          run.chatId === chat.id &&
          run.job.sessionId === sessionId &&
          !run.endedAt,
      );
      if (busy) {
        grantAttachments(hub, busy.id, wake.attachments);
        if (hub.steer(busy.id, steerText(said, wake.timezone), wake.attachments))
          return { botId: bot.id, outcome: "steered" };
      }
    }

    const ref = bot.model ?? wake.defaultModel;
    const model = ref ? findJobModel(models, ref) : undefined;
    // 模型选好之后它的 provider 被退出了：任务发出去也只会在第一次调用模型时失败，所以在这里就说明原因。
    const unusable = ref && model ? await modelProblem(models, ref) : undefined;
    if (!model || unusable) {
      const notice = unusable
        ? unusableModelNotice(unusable)
        : noModelNotice(bot.model ?? undefined, wake.defaultModel ?? undefined);
      const message = await say(chat.id, bot.id, input.fireId, notice);
      return { botId: bot.id, outcome: "no-model", messageId: message.id };
    }

    const before = await background(wake, bot, sessionId, machineId);
    const owner = wake.allBots.find((other) => other.id === chat.botId);
    const prompt = buildPrompt({
      where:
        chat.botId === null
          ? `群聊「${chat.name ?? ""}」`
          : chat.botId === bot.id
            ? "你自己的对话"
            : `Bot ${owner?.name ?? ""} 的对话`,
      background: before.said,
      first: before.first,
      trigger: said,
      triggerKind: author.kind === "routine" && author.botId !== bot.id ? "mention" : author.kind,
      handoff: chosen ? input.handoff : undefined,
      timezone: wake.timezone,
    });
    return start(wake, bot, machineId, model, sessionId, prompt);
  }

  async function dispatchNow(input: DispatchInput): Promise<Dispatched | undefined> {
    const [chat] = await db.select().from(channels).where(eq(channels.id, input.chatId));
    if (!chat) return undefined;
    const { author } = input;
    const text = storable(input.text);
    const fileIds = input.attachments ?? [];
    const trigger = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(messages)
        .values({
          channelId: chat.id,
          authorKind: author.kind,
          authorId: author.kind === "routine" ? author.botId : author.id,
          ...(author.kind === "routine" && {
            routineId: author.id,
            routineName: author.name,
            routineVia: author.via,
          }),
          fireId: input.fireId,
          parts: [{ kind: "text", text }],
        })
        .returning();
      await attach(tx, row!.id, fileIds);
      return row!;
    });
    const attached = fileIds.length
      ? ((await attachmentsOf(db, [trigger.id])).get(trigger.id) ?? [])
      : [];
    const message = present(trigger, null, attached);
    events.publish({ type: "message", message });

    const allBots: BotRow[] = await db
      .select({
        id: bots.id,
        name: bots.name,
        machineId: bots.machineId,
        prompt: bots.prompt,
        model: bots.model,
        thinking: bots.thinking,
        memory: bots.memory,
      })
      .from(bots);
    // Bot 自己的对话里消息只交给它；群聊里是被 @ 的。例行任务所属的 Bot 排在最前面，不用 @。
    const mentioned =
      chat.botId === null ? findMentions(input.mentionsIn ?? text, allBots) : [chat.botId];
    const ids = new Set([...(author.kind === "routine" ? [author.botId] : []), ...mentioned]);
    const woken: Woken[] = [];
    if (ids.size === 0) return { message, woken };

    const settings = await readSettings(db);
    const wake: Wake = {
      chat,
      allBots,
      trigger,
      input,
      text,
      timezone: settings.defaultTimezone,
      teamMemory: settings.teamMemory,
      defaultModel: settings.defaultModel,
      attachments: fileIds.length ? await jobAttachments(db, trigger.id) : [],
    };
    for (const botId of ids) {
      const bot = allBots.find((candidate) => candidate.id === botId);
      if (!bot) continue;
      try {
        woken.push(await wakeBot(wake, bot));
      } catch (error) {
        // 消息已经存下了，所以不让这次请求失败（网页会以为没发出去而重发）；在对话里说明这个 Bot 没有执行。
        console.error(`唤醒 Bot ${bot.id} 出错：`, error);
        const failed = { botId, outcome: "failed" } as const;
        const said = "server 出错了，未执行。原因在 server 的日志里。";
        woken.push(
          await say(chat.id, bot.id, input.fireId, said).then(
            (reply) => ({ ...failed, messageId: reply.id }),
            () => failed,
          ),
        );
      }
    }
    return { message, woken };
  }

  return {
    /**
     * 在一个对话里发一条消息并唤醒该唤醒的 Bot：存下消息、发 `message` 事件，然后逐个唤醒（见本文件开头的四种结果）。
     * 成员发消息和例行任务触发都走它。Bot 自己的对话里唤醒的是那个 Bot；群聊里是文字中 `@` 到的 Bot，一个都没有时只存消息。
     * 返回时被唤醒的 Bot 的任务已经下发，但还没有做完；做完时会发 `run` 事件，并调用 `onEnded` 登记的监听函数。
     * @returns 对话不存在时返回 `undefined`，什么都不做
     * @throws 存这条消息时数据库出错会抛出；消息存下之后唤醒某个 Bot 出的错不抛出，记在那个 Bot 的结果里（`failed`）
     */
    dispatch(input: DispatchInput): Promise<Dispatched | undefined> {
      return exclusive(() => dispatchNow(input));
    },

    /**
     * 排进派发的队列执行 `work`：它和 `dispatch` 一条一条来，不会和唤醒 Bot 交错。换机器用它（D1）：
     * 判断「它有没有正在执行的任务」和改 `machine_id` 之间，不会有消息按旧的机器开出任务。
     * @throws `work` 抛的错原样抛出，不影响队列里后面的
     */
    exclusive,

    /**
     * 取一个对话里的一页消息，从早到晚排；同一时刻的几条按 id 排，每次取到的顺序相同。执行中的回复带着到当时为止的内容。
     * 调用方先确认对话存在、`before` 是这个对话里的消息：`before` 不存在时这里返回空的一页。
     * @param before 只取排在这条消息之前的；不传取最新的一页
     * @param limit 最多几条
     */
    async page(chatId: string, before: string | undefined, limit: number): Promise<MessagePage> {
      const rows = await db
        .select({ message: messages, run: runs })
        .from(messages)
        .leftJoin(runs, eq(runs.id, messages.runId))
        .where(and(eq(messages.channelId, chatId), before ? position("<", before) : undefined))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(limit + 1);
      const shown = rows.slice(0, limit).toReversed();
      const attached = await attachmentsOf(
        db,
        shown
          .filter(({ message }) => message.authorKind === "member")
          .map(({ message }) => message.id),
      );
      // 上面查库的这段时间里，任务可能刚好结束、落库并从 `live` 里清掉：手里这一行还是执行中的样子，内存里又已经没有它了，
      // 直接用会把一条已经结束的回复报成执行中。这样的行重新读一次（库里已经是最终的内容）。
      const stale = shown
        .filter(({ run }) => run?.status === "running" && !live.has(run.id))
        .map(({ message }) => message.id);
      if (stale.length > 0) {
        const fresh = await db
          .select({ message: messages, run: runs })
          .from(messages)
          .leftJoin(runs, eq(runs.id, messages.runId))
          .where(inArray(messages.id, stale));
        const byId = new Map(fresh.map((row) => [row.message.id, row]));
        for (const [index, row] of shown.entries()) shown[index] = byId.get(row.message.id) ?? row;
      }
      return {
        messages: shown.map(({ message, run }) => present(message, run, attached.get(message.id))),
        hasMore: rows.length > limit,
      };
    },

    /**
     * 停止一次任务（PRD C-5）。机器在线时让 runner 停下，任务等它报告后才变成已停止；机器离线时立即标成已停止。
     * 已经结束的什么都不做。库里还是 `running`、内存里却没有的任务（结束时没写成库）在这里直接标成已停止。
     * @returns 有没有这个任务
     */
    async stop(runId: string): Promise<boolean> {
      if (hub.stop(runId) || live.has(runId)) return true;
      const [run] = await db.select().from(runs).where(eq(runs.id, runId));
      if (!run) return false;
      if (run.status !== "running") return true;
      const endedAt = new Date();
      await db.update(runs).set({ status: "cancelled", endedAt }).where(eq(runs.id, runId));
      const [message] = await db.select().from(messages).where(eq(messages.runId, runId));
      if (message)
        events.publish({
          type: "run",
          chatId: message.channelId,
          messageId: message.id,
          botId: run.botId,
          run: present(message, { ...run, status: "cancelled", endedAt }).run!,
        });
      return true;
    },

    /**
     * server 启动时调用一次，在开始接受 runner 的连接之前：上次进程退出时还在执行的任务，内存里的状态已经丢了，
     * 把它们在库里标成失败（原因是「server 重启，任务中断」），回复里还在执行的工具调用改成 `error`，最后加一段 `notice` 写明原因。
     * 机器上这些任务可能还在跑：它们的任务令牌已经失效，runner 重连时 hub 会让它们停下。
     * @returns 收拾了几个任务
     */
    async recover(): Promise<number> {
      const interrupted = await db
        .update(runs)
        .set({ status: "failed", error: RESTART_ERROR, endedAt: new Date() })
        .where(and(eq(runs.status, "running"), notInArray(runs.id, ["", ...live.keys()])))
        .returning({ id: runs.id });
      if (interrupted.length === 0) return 0;
      const replies = await db
        .select({ id: messages.id, parts: messages.parts })
        .from(messages)
        .where(
          inArray(
            messages.runId,
            interrupted.map((run) => run.id),
          ),
        );
      for (const reply of replies) {
        const parts: Part[] = reply.parts.map((part) =>
          part.kind === "tool" && part.state === "running" ? { ...part, state: "error" } : part,
        );
        parts.push({ kind: "notice", text: `任务失败：${RESTART_ERROR}` });
        await db.update(messages).set({ parts }).where(eq(messages.id, reply.id));
      }
      return interrupted.length;
    },

    /**
     * 登记一个监听函数：经 `dispatch` 开出来的任务结束、结果写完库之后调用一次。例行任务用它更新「上一次触发的结果」。
     * 监听函数抛的错只打印。Bot 或机器被删掉而结束的任务也会通知，这时库里可能已经没有这个任务了。
     */
    onEnded(listener: (run: EndedRun) => void): void {
      endListeners.push(listener);
    },

    /**
     * 等到调用这一刻已经排进队列的写库都执行完。删除 Bot、移除机器之前用它，让被停掉的任务先把最后的回复存下来；测试里用它等落库完成。
     * 不会失败：队列里某一条出错只打印。
     */
    settled: (): Promise<void> => tail,
  };
}
