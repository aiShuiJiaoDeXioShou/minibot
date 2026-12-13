/**
 * runner ↔ server 的消息类型与校验（PRD 6.3 节）。server、runner 和 web 都从这里取，不各写一份。
 *
 * 消息都是 WebSocket 上的一条 JSON，用 `type` 区分。runner 发出的 `event` 和 `done` 带任务内递增的 `seq`：
 * server 收到 `done` 后回 `ack`，runner 才丢掉这个任务的缓存；断线重连时 server 在 `welcome` 里告诉 runner
 * 每个任务已经收到哪一条，runner 只补发之后的。模型请求不走这里，走 HTTP 的 `/api/stream`。
 *
 * `call` 和 `result` 是一问一答，不带 `seq`：runner 重连后把还没等到 `result` 的 `call` 原样再发一遍，
 * server 按 `callId` 去重，同一次调用只执行一次。
 *
 * 校验只管字段齐不齐、类型对不对。cron 写得对不对、时间是否已经过去这类要看内容的检查留给 server 的处理函数：
 * 那里能把原因回给模型，而这里校验不过的消息只会被丢掉。
 */

/** 协议版本。消息格式有不兼容的改动时加一，server 会拒绝版本不同的 runner。 */
export const PROTOCOL_VERSION = 1;

/** server 拒绝 runner 时用的关闭码：加入密钥不对、协议版本不同，或同一台机器有了新连接。runner 收到后退出，不重连。 */
export const REJECT_CODE = 4001;

/** 任务结束时的状态。 */
export type JobStatus = "succeeded" | "failed" | "cancelled";

/**
 * 任务执行中的一条事件。`delta` 是文字增量，只给网页实时显示；`text` 是一段完整的文字，
 * 与 `tool_start`、`tool_end` 一起组成 server 入库的回复。`tool_end.output` 已截断到 4 KB。
 */
export type JobEvent =
  | { kind: "delta"; text: string }
  | { kind: "text"; text: string }
  | { kind: "tool_start"; id: string; name: string; args: unknown }
  | { kind: "tool_end"; id: string; ok: boolean; output: string };

/**
 * runner 连上后发的第一条消息。`machineId` 在机器首次运行 runner 时生成，改名不变；
 * `host` 表示这是 server 自己拉起的主机 runner；`running` 是还没收到 `ack` 的任务 id；`ledger` 是台账全文。
 */
export type Hello = {
  type: "hello";
  protocol: number;
  key: string;
  machineId: string;
  name: string;
  os: string;
  arch: string;
  version: string;
  host: boolean;
  running: string[];
  ledger: string;
};

/** 任务的一条事件，`seq` 从 1 开始，同一任务内递增。 */
export type EventMessage = { type: "event"; jobId: string; seq: number; event: JobEvent };

/** 任务结束，是这个任务的最后一条消息。`ledger`、`memory`（Bot 记忆）只在本次任务改了它们时带上全文。 */
export type Done = {
  type: "done";
  jobId: string;
  seq: number;
  status: JobStatus;
  error?: string;
  ledger?: string;
  memory?: string;
};

/**
 * 例行任务的定时触发：`cron` 是 5 段的 cron 表达式；`at` 是一次性的时间（ISO 8601），触发后例行任务自动删除。
 * `at` 不带时区偏移时，和 `cron` 一样按 `timezone`（IANA 时区名）解释；`timezone` 不写就用团队默认时区。
 */
export type RoutineSchedule =
  | { cron: string; at?: undefined; timezone?: string }
  | { at: string; cron?: undefined; timezone?: string };

/**
 * `routine` 工具的参数（PRD 4.6 节）。操作的都是发起调用的那个 Bot 名下的例行任务，发到哪个对话由 server 按任务所在的对话决定，
 * 所以这里没有 Bot 和对话。
 * - `create`：`schedule` 和 `webhook: true` 至少有一样。
 * - `update`：只带要改的字段。`schedule: null` 表示去掉定时触发，`webhook: false` 表示关掉 webhook；
 *   改完之后是否还剩一种触发方式，这里判断不了，由 server 检查。
 */
export type RoutineArgs =
  | {
      action: "create";
      name: string;
      instruction: string;
      schedule?: RoutineSchedule;
      webhook: boolean;
    }
  | { action: "list" }
  | {
      action: "update";
      id: string;
      name?: string;
      instruction?: string;
      schedule?: RoutineSchedule | null;
      webhook?: boolean;
    }
  | { action: "delete"; id: string };

/**
 * Bot 调用了需要 server 执行的工具，目前只有 `routine`。`callId` 由 runner 生成，每次调用不同；
 * 重连后补发的 `call` 带着原来的 `callId`。
 */
export type Call = {
  type: "call";
  jobId: string;
  callId: string;
  tool: "routine";
  args: RoutineArgs;
};

/** runner 发给 server 的消息。 */
export type RunnerMessage = Hello | EventMessage | Done | Call;

/** server 对 `hello` 的回复。`acked` 是 `hello.running` 里每个任务 server 已收到的最大 `seq`，不认识的任务是 0。 */
export type Welcome = { type: "welcome"; acked: Record<string, number> };

/**
 * 模型的元数据，取自 server 上 pi 的模型目录，去掉了 `headers`。runner 原样交给 pi，
 * 自己只读 `contextWindow`；转发时 server 按 `provider` 和 `id` 重新查一次，不信任这里的其他字段。
 */
export type JobModel = { provider: string; id: string; contextWindow: number } & Record<
  string,
  unknown
>;

/**
 * 一次任务。`token` 用于 `/api/stream` 鉴权，任务结束后失效；`prompt` 是 server 拼好的用户消息
 * （对话里的新消息加上这次的指令）；`sessionId` 决定 runner 接着哪个会话文件：相同的接着同一段上下文；`memory` 是团队记忆全文。
 */
export type Job = {
  type: "job";
  jobId: string;
  sessionId: string;
  token: string;
  bot: { id: string; name: string; prompt: string };
  model: JobModel;
  memory: string;
  prompt: string;
};

/** 插话：把 `text` 作为用户消息插进正在执行的任务。任务已结束时 runner 忽略它。 */
export type Steer = { type: "steer"; jobId: string; text: string };

/** 停止任务。任务已结束时 runner 忽略它。 */
export type Abort = { type: "abort"; jobId: string };

/** server 已收到任务的 `done`，runner 可以丢掉这个任务的缓存。 */
export type Ack = { type: "ack"; jobId: string };

/** 对一次 `call` 的回复。`content` 和 `error` 都是给模型看的文字，runner 原样作为工具结果。 */
export type Result =
  | { type: "result"; callId: string; ok: true; content: string }
  | { type: "result"; callId: string; ok: false; error: string };

/** server 发给 runner 的消息。 */
export type ServerMessage = Welcome | Job | Steer | Abort | Ack | Result;

type Check = (value: unknown) => boolean;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str: Check = (v) => typeof v === "string";
// 有内容的字符串：名称、指令、id 这类不能为空的字段。
const filled: Check = (v) => typeof v === "string" && v.trim() !== "";
const bool: Check = (v) => typeof v === "boolean";
const count: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 0;
const any: Check = () => true;
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    isObject(v) && Object.entries(fields).every(([key, check]) => check(v[key]));
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    values.includes(v as string);

// 按 `tag` 字段的值选一种检查。用 `Object.hasOwn` 是为了不把 `constructor`、`toString` 这类继承来的属性当成一种取值。
const tagged =
  (tag: string, kinds: Record<string, Check>): Check =>
  (v) => {
    if (!isObject(v)) return false;
    const kind = v[tag];
    return typeof kind === "string" && Object.hasOwn(kinds, kind) && kinds[kind](v);
  };

const jobEvent = tagged("kind", {
  delta: shape({ text: str }),
  text: shape({ text: str }),
  tool_start: shape({ id: str, name: str, args: any }),
  tool_end: shape({ id: str, ok: bool, output: str }),
});

const routineSchedule: Check = (v) =>
  isObject(v) &&
  optional(filled)(v.timezone) &&
  (v.at === undefined ? filled(v.cron) : v.cron === undefined && filled(v.at));
const routineArgs = tagged("action", {
  create: (v) =>
    isObject(v) &&
    (v.schedule === undefined ? v.webhook === true : routineSchedule(v.schedule)) &&
    shape({ name: filled, instruction: filled, webhook: bool })(v),
  list: any,
  update: shape({
    id: filled,
    name: optional(filled),
    instruction: optional(filled),
    schedule: (v) => v === null || optional(routineSchedule)(v),
    webhook: optional(bool),
  }),
  delete: shape({ id: filled }),
});

const runnerMessage = tagged("type", {
  hello: shape({
    protocol: count,
    key: str,
    machineId: str,
    name: str,
    os: str,
    arch: str,
    version: str,
    host: bool,
    running: (v) => Array.isArray(v) && v.every(str),
    ledger: str,
  }),
  event: shape({ jobId: str, seq: count, event: jobEvent }),
  done: shape({
    jobId: str,
    seq: count,
    status: oneOf("succeeded", "failed", "cancelled"),
    error: optional(str),
    ledger: optional(str),
    memory: optional(str),
  }),
  call: shape({ jobId: str, callId: filled, tool: oneOf("routine"), args: routineArgs }),
});

const serverMessage = tagged("type", {
  welcome: shape({ acked: (v) => isObject(v) && Object.values(v).every(count) }),
  job: shape({
    jobId: str,
    sessionId: str,
    token: str,
    bot: shape({ id: str, name: str, prompt: str }),
    model: shape({ provider: str, id: str, contextWindow: count }),
    memory: str,
    prompt: str,
  }),
  steer: shape({ jobId: str, text: str }),
  abort: shape({ jobId: str }),
  ack: shape({ jobId: str }),
  result: (v) =>
    isObject(v) &&
    filled(v.callId) &&
    (v.ok === true ? str(v.content) : v.ok === false && str(v.error)),
});

function parse<T>(json: string, check: Check): T | undefined {
  let msg: unknown;
  try {
    msg = JSON.parse(json);
  } catch {
    // 不是 JSON，按格式不对处理
    return undefined;
  }
  return check(msg) ? (msg as T) : undefined;
}

/**
 * 解析 runner 发来的一条消息。内容来自网络，不可信。
 * 不检查 `hello.protocol` 是否等于 `PROTOCOL_VERSION`，由调用方检查并给出拒绝原因。
 * @param text WebSocket 收到的原始文本
 * @returns 字段齐全、类型正确的消息；否则返回 `undefined`
 */
export function parseRunnerMessage(text: string): RunnerMessage | undefined {
  return parse(text, runnerMessage);
}

/**
 * 解析 server 发来的一条消息。
 * @param text WebSocket 收到的原始文本
 * @returns 字段齐全、类型正确的消息；否则返回 `undefined`
 */
export function parseServerMessage(text: string): ServerMessage | undefined {
  return parse(text, serverMessage);
}
