/**
 * 网页里用到的数据类型：机器、Bot、对话、消息、例行任务、模型（概念见 PRD 第 2 节，表见 6.5 节）。
 * server 的 HTTP 接口还没有定，这些是页面需要的样子；接口定下来后，和 server 共用的部分移到 `@minibot/protocol`。
 * 时间一律是毫秒时间戳，显示时用 `lib/format.ts` 格式化。
 */

/** 团队成员。 */
export type Member = { id: string; name: string; email: string };

/** 装了 runner 的一台机器。`ledger` 是 server 上的台账副本（Markdown），机器离线时也能看。 */
export type Machine = {
  id: string;
  name: string;
  online: boolean;
  /** server 自己那台机器，不能移除（PRD D-8）。 */
  isHost: boolean;
  os: string;
  runnerVersion: string;
  lastSeenAt: number;
  ledger: string;
  ledgerSyncedAt?: number;
};

/** 住在某台机器上的 Bot。`model` 为空时用团队的默认模型。 */
export type Bot = {
  id: string;
  name: string;
  machineId: string;
  prompt: string;
  model?: string;
  /** 这个 Bot 自己的对话。 */
  chatId: string;
};

/** 对话：某个 Bot 自己的对话，或成员建的群聊。 */
export type Chat =
  | { id: string; kind: "bot"; botId: string }
  | { id: string; kind: "group"; name: string };

/** 一次任务的状态。`lost` 是机器断线期间显示的「失联」，重连后以机器上报的为准。 */
export type RunStatus = "running" | "succeeded" | "failed" | "cancelled" | "lost";

/** 一次任务。 */
export type Run = { id: string; status: RunStatus; startedAt: number; endedAt?: number };

/** Bot 用的工具（PRD N-5、R-1）。 */
type ToolName = "bash" | "read" | "write" | "edit" | "routine";

/** 消息里的一段。Bot 的一条回复由文字和工具调用交替组成。 */
export type Part =
  | { kind: "text"; text: string }
  | {
      kind: "tool";
      id: string;
      tool: ToolName;
      /** bash 是命令；read、write、edit 是文件路径；routine 是例行任务的名称。 */
      target: string;
      state: "running" | "ok" | "error";
      output?: string;
      /** 输出超过 4 KB 被截断了（PRD C-3）。 */
      truncated?: boolean;
    }
  /** 不是 Bot 说的话，是系统替它说的，例如机器离线时（PRD C-7）。 */
  | { kind: "notice"; text: string };

/** 消息的作者。例行任务触发时发出的那条消息，作者是例行任务。 */
export type Author =
  | { kind: "member"; id: string }
  | { kind: "bot"; id: string }
  | { kind: "routine"; id: string; botId: string; via: "schedule" | "webhook" | "manual" };

/** 对话里的一条消息。对话是一条按时间排列的消息流，没有线程（PRD C-1）。 */
export type Message = {
  id: string;
  chatId: string;
  /** 例行任务的触发标记：同一次触发发出的指令和各个 Bot 的回复带同一个值（PRD R-5）。成员触发的没有。 */
  fireId?: string;
  author: Author;
  createdAt: number;
  parts: Part[];
  /** Bot 的回复才有：这条回复对应的那次任务。 */
  run?: Run;
};

/** 例行任务（PRD 4.6）。`schedule` 和 `webhook` 至少有一个。 */
export type Routine = {
  id: string;
  botId: string;
  name: string;
  instruction: string;
  schedule?:
    | { kind: "cron"; cron: string; text: string; timezone: string }
    | { kind: "once"; at: number; timezone: string };
  /** 完整的 webhook 地址。 */
  webhook?: string;
  chatId: string;
  enabled: boolean;
  nextAt?: number;
  lastAt?: number;
  lastStatus?: RunStatus;
  count: number;
};

/** pi 支持的一个模型 provider，以及 server 上有没有它的凭证。 */
export type Provider = {
  id: string;
  name: string;
  connected: boolean;
  /** 能用哪几种方式接入。 */
  auth: ("apiKey" | "oauth")[];
  /** 接入后可选的模型，`provider/model` 的形式。 */
  models: string[];
};

/**
 * 网页里接入模型时的一步（PRD M-5、M-6）。server 把 pi 登录过程中的提问和通知转成这几种，
 * 网页按顺序显示，用户的回答再传回去。
 */
export type LoginStep =
  | { kind: "choose"; options: { id: "apiKey" | "oauth"; label: string; hint: string }[] }
  | { kind: "prompt"; message: string; secret: boolean; placeholder?: string }
  | { kind: "select"; message: string; options: string[] }
  /** 打开授权链接；`pasteBack` 为真时，授权后浏览器跳到的 localhost 地址要粘贴回来。 */
  | { kind: "open-url"; message: string; url: string; pasteBack: boolean }
  | { kind: "device-code"; url: string; code: string }
  | { kind: "waiting"; message: string }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };
