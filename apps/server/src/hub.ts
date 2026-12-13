/**
 * runner 连接与执行中的任务：校验 `hello`、每台机器只保留最新的一条连接、下发任务、
 * 收 `event`/`done` 并拼出 Bot 的回复、发放和回收 `/api/stream` 用的任务令牌。
 *
 * 任务状态目前只在内存里，server 重启后丢失；接上数据库后改为 `done` 时写 `runs` 和 `messages` 表。
 * 事件按 `seq` 去重：runner 重连后会补发 server 没确认的部分，重复的直接丢掉。
 *
 * `routine` 工具的 `call` 转给外面传进来的处理函数，结果用 `result` 发回。按 `callId` 去重：runner 重连后会把没等到
 * `result` 的 `call` 再发一遍，这时不再执行，回的是第一次的结果。例行任务的存储和调度不在这里。
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Usage } from "@earendil-works/pi-ai";
import {
  type Call,
  type Hello,
  type Job,
  type JobModel,
  type JobStatus,
  PROTOCOL_VERSION,
  REJECT_CODE,
  type RoutineArgs,
  type RunnerMessage,
  type ServerMessage,
  parseRunnerMessage,
} from "@minibot/protocol";
import type { WebSocket } from "ws";
import type { StreamGrant } from "./llm.ts";

// Bot 回复里的一段：文字，或一次工具调用（`ok` 和 `output` 在工具结束后才有）。
type Part =
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; args: unknown; ok?: boolean; output?: string };

/** 一次任务在 server 上的状态。`seq` 是已收到的最后一条事件。 */
export type JobState = {
  id: string;
  machineId: string;
  botId: string;
  sessionId: string;
  status: "running" | JobStatus;
  error?: string;
  parts: Part[];
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number };
  seq: number;
  token: string;
};

/** `startJob` 的参数：除 id 和令牌以外 `job` 消息需要的内容。 */
export type JobInput = Omit<Job, "type" | "jobId" | "token"> & {
  machineId: string;
  model: JobModel;
};

/**
 * 一次 `routine` 调用是从哪里发起的。操作的是 `botId` 名下的例行任务；新建的例行任务发到 `jobId` 这个任务所在的对话（PRD R-2）。
 * `sessionId` 不一定是对话的 id：例行任务触发的任务每次用一个新的会话 id。
 */
export type CallSource = { jobId: string; machineId: string; botId: string; sessionId: string };

/** `createHub` 的回调，都可以不传。 */
export type HubOptions = {
  /** runner 连上时、在 `done` 里带回台账时调用。 */
  onLedger?: (machineId: string, ledger: string) => void;
  /** runner 在 `done` 里带回 Bot 记忆时调用。 */
  onMemory?: (botId: string, memory: string) => void;
  /**
   * 执行 Bot 的一次 `routine` 调用，返回给模型看的内容。失败时抛 `Error`，`message` 会原样交给模型，所以要写成模型看得懂的原因。
   * `args` 只校验过字段和类型：cron 是否合法、`at` 是不是一个时间、时区是否存在、`id` 是不是这个 Bot 名下的、
   * 修改后是否还剩一种触发方式，都要在这里检查。同一个 `callId` 只会调用一次；不传时所有调用都回失败。
   */
  onRoutine?: (source: CallSource, args: RoutineArgs) => Promise<string>;
};

type Outcome = { ok: true; content: string } | { ok: false; error: string };

const send = (ws: WebSocket, msg: ServerMessage) => ws.send(JSON.stringify(msg));

/** 在线的 runner 连接与它们上面的任务。 */
export type Hub = ReturnType<typeof createHub>;

/**
 * 创建 hub。
 * @param joinKey 加入密钥，`hello.key` 不等于它的连接会被拒绝
 */
export function createHub(joinKey: string, { onLedger, onMemory, onRoutine }: HubOptions = {}) {
  const runners = new Map<string, { ws: WebSocket; hello: Hello }>();
  // shortcut: 结束的任务一直留在内存里，接上数据库（M1）后在 done 时落库并从这里删掉。
  const jobs = new Map<string, JobState>();
  const tokens = new Map<string, JobState>();
  // 执行中的任务已经收到的调用：任务 id → `callId` → 结果。任务结束时整个删掉。
  const calls = new Map<string, Map<string, Promise<Outcome>>>();

  function onHello(ws: WebSocket, hello: Hello) {
    if (hello.protocol !== PROTOCOL_VERSION)
      return ws.close(
        REJECT_CODE,
        `协议版本不同：server ${PROTOCOL_VERSION}，runner ${hello.protocol}`,
      );
    if (hello.key !== joinKey) return ws.close(REJECT_CODE, "加入密钥不对");
    runners.get(hello.machineId)?.ws.close(REJECT_CODE, "同一台机器有了新的连接");
    runners.set(hello.machineId, { ws, hello });
    const acked = Object.fromEntries(hello.running.map((id) => [id, jobs.get(id)?.seq ?? 0]));
    send(ws, { type: "welcome", acked });
    onLedger?.(hello.machineId, hello.ledger);
    // runner 不再报告的任务，说明 runner 进程重启过，任务已经中断。
    for (const job of jobs.values())
      if (
        job.machineId === hello.machineId &&
        job.status === "running" &&
        !hello.running.includes(job.id)
      )
        finish(job, "failed", "runner 重启，任务中断");
    console.log(`runner 已连接：${hello.name}（${hello.machineId}）`);
  }

  function finish(job: JobState, status: JobStatus, error?: string) {
    job.status = status;
    job.error = error;
    tokens.delete(job.token);
    calls.delete(job.id);
  }

  async function onCall(ws: WebSocket, machineId: string, msg: Call) {
    const job = jobs.get(msg.jobId);
    let outcome: Promise<Outcome> | Outcome | undefined;
    // 只认这条连接所在机器上执行中的任务：任务结束后不能再改例行任务，别的机器也不能冒用任务 id。
    if (job?.status !== "running" || job.machineId !== machineId)
      outcome = { ok: false, error: "任务已经结束或不存在，不能再调用 routine" };
    else if (!onRoutine) outcome = { ok: false, error: "server 还不支持例行任务" };
    else {
      const seen = calls.get(job.id) ?? new Map<string, Promise<Outcome>>();
      calls.set(job.id, seen);
      outcome = seen.get(msg.callId);
      if (!outcome) {
        const { id: jobId, botId, sessionId } = job;
        // 放在 async 函数里调用，处理函数同步抛出的错误也变成失败的结果，不会让进程退出。
        outcome = (async () => onRoutine({ jobId, machineId, botId, sessionId }, msg.args))().then(
          (content): Outcome => ({ ok: true, content }),
          (error: unknown): Outcome => ({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        seen.set(msg.callId, outcome);
      }
    }
    // 回在收到这条 `call` 的连接上。等结果的时候 runner 换了连接也不要紧：它会在新连接上重发，那一条再回一次。
    send(ws, { type: "result", callId: msg.callId, ...(await outcome) });
  }

  function onMessage(ws: WebSocket, machineId: string, msg: RunnerMessage) {
    if (msg.type === "hello") return;
    if (msg.type === "call") return void onCall(ws, machineId, msg);
    const job = jobs.get(msg.jobId);
    if (msg.type === "done") {
      // 不认识的任务（server 重启过）也要 ack，否则 runner 一直留着它的缓存。
      send(ws, { type: "ack", jobId: msg.jobId });
      if (!job || job.status !== "running") return;
      job.seq = msg.seq;
      finish(job, msg.status, msg.error);
      if (msg.ledger !== undefined) onLedger?.(job.machineId, msg.ledger);
      if (msg.memory !== undefined) onMemory?.(job.botId, msg.memory);
      return;
    }
    if (!job || msg.seq <= job.seq) return;
    job.seq = msg.seq;
    const e = msg.event;
    if (e.kind === "text") job.parts.push({ type: "text", text: e.text });
    else if (e.kind === "tool_start")
      job.parts.push({ type: "tool", id: e.id, name: e.name, args: e.args });
    else if (e.kind === "tool_end") {
      const part = job.parts.find((p) => p.type === "tool" && p.id === e.id);
      if (part?.type === "tool") Object.assign(part, { ok: e.ok, output: e.output });
    }
  }

  return {
    /** 接管一条刚建立的 runner 连接。第一条消息必须是合法的 `hello`，否则关闭连接。之后的非法消息直接丢掉。 */
    attach(ws: WebSocket) {
      let hello: Hello | undefined;
      ws.on("message", (data) => {
        const msg = parseRunnerMessage(String(data));
        if (!hello) {
          if (msg?.type !== "hello") return ws.close(REJECT_CODE, "第一条消息必须是 hello");
          hello = msg;
          return onHello(ws, msg);
        }
        if (msg) onMessage(ws, hello.machineId, msg);
      });
      ws.on("close", () => {
        if (hello && runners.get(hello.machineId)?.ws === ws) runners.delete(hello.machineId);
      });
    },

    /** 在线的机器。 */
    machines: () => [...runners.values()].map((r) => r.hello),

    /**
     * 把任务下发给它所在的机器。
     * @returns 任务 id；机器不在线时返回 `undefined`，不创建任务
     */
    startJob(input: JobInput): string | undefined {
      const runner = runners.get(input.machineId);
      if (!runner) return undefined;
      const { machineId, ...rest } = input;
      const job: JobState = {
        id: randomUUID(),
        machineId,
        botId: input.bot.id,
        sessionId: input.sessionId,
        status: "running",
        parts: [],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        seq: 0,
        token: randomBytes(24).toString("base64url"),
      };
      jobs.set(job.id, job);
      tokens.set(job.token, job);
      send(runner.ws, { type: "job", jobId: job.id, token: job.token, ...rest });
      return job.id;
    },

    /**
     * 插话或停止。任务不存在、已结束或机器不在线时什么都不做。
     * @returns 是否发出了消息
     */
    control(jobId: string, action: { type: "steer"; text: string } | { type: "abort" }): boolean {
      const job = jobs.get(jobId);
      const runner = job && runners.get(job.machineId);
      if (job?.status !== "running" || !runner) return false;
      send(runner.ws, { ...action, jobId });
      return true;
    },

    /** 查任务状态。 */
    job: (id: string): JobState | undefined => jobs.get(id),

    /** 给 `/api/stream` 用：执行中任务的令牌才有效，用量累加到这个任务上。 */
    authorize(token: string): StreamGrant | undefined {
      const job = tokens.get(token);
      if (!job) return undefined;
      return {
        // Bot 和会话的 id 长度不固定，取定长的哈希；同一个 Bot 的同一个会话得到同一个值。
        session: createHash("sha256")
          .update(`${job.botId}\n${job.sessionId}`)
          .digest("hex")
          .slice(0, 32),
        onUsage(u: Usage) {
          job.usage.input += u.input;
          job.usage.output += u.output;
          job.usage.cacheRead += u.cacheRead;
          job.usage.cacheWrite += u.cacheWrite;
        },
      };
    },
  };
}
