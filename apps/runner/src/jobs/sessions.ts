/**
 * 会话存盘与上下文压缩。每个会话一个文件 `bots/<botId>/sessions/<sessionId>.jsonl`（`sessionId` 由 server 在 `job` 里给），
 * 同时就是这个 Bot 的完整工作日志。
 *
 * 文件里每行一条记录：`{ type: "message", message }` 是一条消息（不含系统消息，系统提示词每次任务重新生成）；
 * `{ type: "compaction", summary, firstKept }` 表示从这里起，第 `firstKept` 行（从 0 数）之前的消息由 `summary` 代替。
 * 压缩不删除原文，读回时只取最后一次压缩的摘要和它保留的消息。消息内容是 pi 的格式，这里只读 `role` 和 `content` 字段。
 *
 * 图片（D7 的附件、连接返回的）在会话文件里存的是原图。读回时只留最近的 `KEPT_IMAGES` 张，更早的换成一行说明：
 * 每次请求模型都要把上下文里的图片再发一遍，留着全部的话，一张截图在之后的每一轮里都要付一次钱，直到被压缩掉。
 * 同一次任务里新加的图片不受影响（它们在内存里，不经过这里）。
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { botDir } from "#machine/home.ts";

/** 会话里的一条消息。完整结构由 pi 定义，这里只用到 `role`。 */
export type Msg = { role: string };

/** 一个打开的会话文件。 */
export type Session = {
  /** 读回的消息：有压缩时第一条是摘要。直接作为新任务的上下文。 */
  messages: Msg[];
  /** 追加一条消息。按调用顺序写入。 */
  append(message: Msg): Promise<void>;
  /**
   * 记录一次压缩。
   * @param firstKept 保留的第一条消息，必须是读回的或 `append` 过的那个对象
   * @returns 代替被压缩部分的摘要消息
   */
  compact(summary: string, firstKept: Msg): Promise<Msg>;
};

/** 读回会话时留下的最近几张图片，见文件开头。 */
export const KEPT_IMAGES = 4;

/** 更早的图片换成的说明。 */
export const DROPPED_IMAGE_TEXT =
  "（这里原来有一张图片，之前已经看过；较早的图片不再随上下文发给你）";

// 从后往前数，第 `KEPT_IMAGES` 张之前的图片换成一行说明。返回新的消息对象，不改原来的（原来的对象用来记行号）。
function dropOldImages(messages: Msg[]): Msg[] {
  let seen = 0;
  const out = [...messages];
  for (let i = out.length - 1; i >= 0; i--) {
    const content = (out[i] as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    let changed = false;
    const next = (content as { type?: unknown }[])
      .toReversed()
      .map((block) => {
        if (block?.type !== "image") return block;
        seen += 1;
        if (seen <= KEPT_IMAGES) return block;
        changed = true;
        return { type: "text", text: DROPPED_IMAGE_TEXT };
      })
      .toReversed();
    if (changed) out[i] = { ...out[i], content: next } as Msg;
  }
  return out;
}

// 把摘要包装成一条用户消息，放在保留的消息前面。
function summaryMessage(summary: string): Msg {
  const content = `（以下是这段对话里较早内容的摘要，原文在会话文件里）\n\n${summary}`;
  return { role: "user", content, timestamp: Date.now() } as Msg;
}

/**
 * 打开会话文件并读回上下文。文件不存在时是空会话。写坏的行（进程在写入时退出）跳过。
 * 调用方先用 `isSafeId` 检查过两个 id。
 */
export async function openSession(botId: string, sessionId: string): Promise<Session> {
  const file = join(botDir(botId), "sessions", `${sessionId}.jsonl`);
  const text = await readFile(file, "utf8").catch(() => "");
  const rows = text.split("\n").filter(Boolean);
  // 每条消息对象对应的行号，压缩时用来写 firstKept。
  const lineOf = new WeakMap<Msg, number>();
  let summary: string | undefined;
  let firstKept = 0;
  const loaded: [number, Msg][] = [];
  rows.forEach((row, i) => {
    try {
      const record = JSON.parse(row);
      if (record.type === "message") loaded.push([i, record.message]);
      if (record.type === "compaction") [summary, firstKept] = [record.summary, record.firstKept];
    } catch {
      // 写到一半的行，丢掉这一条
    }
  });
  const messages = loaded
    .filter(([i]) => i >= firstKept)
    .map(([i, message]) => (lineOf.set(message, i), message));
  if (summary !== undefined) messages.unshift(summaryMessage(summary));
  const sent = dropOldImages(messages);
  // 换过图片的消息是新对象，也要记上行号：压缩时可能以它为保留的第一条。
  sent.forEach((message, i) => {
    const line = lineOf.get(messages[i]!);
    if (line !== undefined) lineOf.set(message, line);
  });

  let lines = rows.length;
  // 写入排成一条链，保证行号和文件里的实际顺序一致。
  let queue = mkdir(dirname(file), { recursive: true }).then(() => {});
  const write = (record: Record<string, unknown>) => {
    queue = queue.then(() => appendFile(file, `${JSON.stringify(record)}\n`));
    return queue;
  };
  return {
    messages: sent,
    append(message) {
      lineOf.set(message, lines++);
      return write({ type: "message", message });
    },
    async compact(newSummary, kept) {
      const line = lineOf.get(kept) ?? lines;
      lines++;
      await write({ type: "compaction", summary: newSummary, firstKept: line });
      return summaryMessage(newSummary);
    },
  };
}

// 一张图片按这么多 token 算。各家按分辨率计费，一般在一两千以内；按 base64 的长度算会大出上千倍，一张截图就触发压缩。
const IMAGE_TOKENS = 1600;

/** 估算消息占用的 token：按 JSON 的字节数除以 4，中文和英文都只是大概；图片（D7 的附件、MCP 工具结果里的）每张按 `IMAGE_TOKENS` 算。 */
function estimate(m: Msg): number {
  let images = 0;
  const json = JSON.stringify(m, (_key, value: unknown) => {
    if (
      typeof value === "object" &&
      value !== null &&
      (value as { type?: unknown }).type === "image"
    ) {
      images += 1;
      return undefined;
    }
    return value;
  });
  return Buffer.byteLength(json) / 4 + images * IMAGE_TOKENS;
}

/**
 * 判断要不要压缩、从哪里切。估算超过上下文长度的 75% 时压缩，保留最近约 30% 的消息。
 * 切点不落在工具结果上，避免工具调用和它的结果被拆开。
 * @param messages 要发给模型的消息，第一条可以是系统消息（不参与压缩）
 * @returns 保留部分的起点下标；不需要压缩时返回 `undefined`。`messages[起始..返回值)` 是要总结的部分
 */
export function planCompaction(messages: Msg[], contextWindow: number): number | undefined {
  const sizes = messages.map(estimate);
  if (sizes.reduce((a, b) => a + b, 0) <= contextWindow * 0.75) return undefined;
  const start = messages[0]?.role === "system" ? 1 : 0;
  let cut = messages.length;
  let kept = 0;
  for (const size of sizes.slice(start).toReversed()) {
    if (kept + size > contextWindow * 0.3) break;
    kept += size;
    cut--;
  }
  while (messages[cut]?.role === "toolResult") cut++;
  return cut > start ? cut : undefined;
}
