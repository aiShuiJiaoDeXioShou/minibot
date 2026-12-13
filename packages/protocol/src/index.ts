/**
 * runner ↔ server 的消息类型与校验（PRD 6.3 节）。server、runner 和 web 都从这里取，不各写一份。
 *
 * 消息都是 WebSocket 上的一条 JSON，用 `type` 区分。runner 发出的 `event` 和 `done` 带任务内递增的 `seq`：
 * server 收到 `done` 后回 `ack`，runner 才丢掉这个任务的缓存；断线重连时 server 在 `welcome` 里告诉 runner
 * 每个任务已经收到哪一条，runner 只补发之后的。模型请求不走这里，走 HTTP 的 `/api/stream`。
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

/** runner 发给 server 的消息。 */
export type RunnerMessage = Hello | EventMessage | Done;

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

/** server 发给 runner 的消息。 */
export type ServerMessage = Welcome | Job | Steer | Abort | Ack;

type Check = (value: unknown) => boolean;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str: Check = (v) => typeof v === "string";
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

const jobEventShapes: Record<string, Record<string, Check>> = {
  delta: { text: str },
  text: { text: str },
  tool_start: { id: str, name: str, args: any },
  tool_end: { id: str, ok: bool, output: str },
};
const jobEvent: Check = (v) =>
  isObject(v) &&
  typeof v.kind === "string" &&
  Object.hasOwn(jobEventShapes, v.kind) &&
  shape(jobEventShapes[v.kind])(v);

const runnerShapes: Record<string, Record<string, Check>> = {
  hello: {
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
  },
  event: { jobId: str, seq: count, event: jobEvent },
  done: {
    jobId: str,
    seq: count,
    status: oneOf("succeeded", "failed", "cancelled"),
    error: optional(str),
    ledger: optional(str),
    memory: optional(str),
  },
};

const serverShapes: Record<string, Record<string, Check>> = {
  welcome: { acked: (v) => isObject(v) && Object.values(v).every(count) },
  job: {
    jobId: str,
    sessionId: str,
    token: str,
    bot: shape({ id: str, name: str, prompt: str }),
    model: shape({ provider: str, id: str, contextWindow: count }),
    memory: str,
    prompt: str,
  },
  steer: { jobId: str, text: str },
  abort: { jobId: str },
  ack: { jobId: str },
};

function parse<T>(text: string, shapes: Record<string, Record<string, Check>>): T | undefined {
  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    // 不是 JSON，按格式不对处理
    return undefined;
  }
  if (!isObject(msg) || typeof msg.type !== "string" || !Object.hasOwn(shapes, msg.type))
    return undefined;
  return shape(shapes[msg.type])(msg) ? (msg as T) : undefined;
}

/**
 * 解析 runner 发来的一条消息。内容来自网络，不可信。
 * 不检查 `hello.protocol` 是否等于 `PROTOCOL_VERSION`，由调用方检查并给出拒绝原因。
 * @param text WebSocket 收到的原始文本
 * @returns 字段齐全、类型正确的消息；否则返回 `undefined`
 */
export function parseRunnerMessage(text: string): RunnerMessage | undefined {
  return parse(text, runnerShapes);
}

/**
 * 解析 server 发来的一条消息。
 * @param text WebSocket 收到的原始文本
 * @returns 字段齐全、类型正确的消息；否则返回 `undefined`
 */
export function parseServerMessage(text: string): ServerMessage | undefined {
  return parse(text, serverShapes);
}
