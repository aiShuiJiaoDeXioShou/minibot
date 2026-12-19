/**
 * Bot：Bot 本身、头像，和新建、编辑的请求体（D1）。
 */
import type { Thinking } from "#common/thinking.ts";

/** Bot 头像：身体形状和颜色（`bot-1` 到 `bot-6` 中的第几个），网页按它画（DESIGN.md「头像」）。 */
export type BotAvatarLook = {
  shape: "round" | "squircle" | "pill" | "cloud" | "gear" | "pebble";
  color: 1 | 2 | 3 | 4 | 5 | 6;
};

/**
 * 团队里的一个 Bot（D1：Bot 先是团队的成员，机器是它的工作环境）。`model` 是 `provider/id`，没有时用团队的默认模型。
 * `machineId` 是它现在在哪台机器上干活，没有这个字段就是「没有机器」：新建时选了「先不安排」，或者它所在的机器被移除了。
 * `memory` 是 Bot 记忆全文（Markdown），主本在 server 上：任务下发时带给 runner，任务结束时有变化就报回来存下（PRD 6.4）。
 * 网页只读；`memoryUpdatedAt` 是最近一次被 Bot 改动的时间，从没改过时没有。
 * `thinking` 是思考强度，新建的 Bot 是 `off`。它实际用的模型不支持思考时，值照旧保留，只是任务里不带。
 */
export type Bot = {
  id: string;
  name: string;
  /** 新建时选的头像。没有时（选这个功能之前建的 Bot）网页按 id 算一个，同一个 id 总是同一个头像。 */
  avatar?: BotAvatarLook;
  machineId?: string | undefined;
  prompt: string;
  model?: string | undefined;
  thinking: Thinking;
  /** 这个 Bot 自己的对话。 */
  chatId: string;
  memory: string;
  memoryUpdatedAt?: number;
  /** 它在任何一个对话里有正在执行的任务（含例行任务）。 */
  running: boolean;
};

/**
 * `POST /api/bots` 的请求体（D1）。`prompt` 可以是空字符串（先空着，之后在对话里告诉它）。`model` 不写就用默认模型。
 * `machineId` 是让它在哪台机器上干活，不写就是「先不安排」（网页上默认选主机，由网页填上主机的 id）。
 */
export type CreateBotBody = {
  name: string;
  prompt: string;
  model?: string;
  machineId?: string;
  /** 选的头像；不写时网页按 id 算一个。 */
  avatar?: BotAvatarLook;
};

/**
 * `PATCH /api/bots/:id` 的请求体，只写要改的字段。`model` 写 `null` 表示改回用默认模型。
 * `machineId` 是换机器（D1），写 `null` 表示取消安排（变成「没有机器」）。它正在执行任务时不能换，409。
 * `thinking` 只认 `off`、`low`、`medium`、`high`，别的值 400；从它的下一次任务开始生效，正在执行的任务不变。
 */
export type UpdateBotBody = {
  name?: string;
  prompt?: string;
  model?: string | null;
  thinking?: Thinking;
  machineId?: string | null;
};
