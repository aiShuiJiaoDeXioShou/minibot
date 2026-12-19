/**
 * runner 进程：主动连上 server，收任务、在本进程里并发执行、把事件发回去。
 *
 * 第一次连接用加入密钥加入，server 在 `welcome` 里发来机器凭证，存进数据目录（`home.ts` 的 `machineFile`），以后都用它连接。
 * 断线后按 1 秒到 30 秒退避重连，执行中的任务不受影响。每个任务的 `event` 和 `done` 都先放进它自己的发件箱，
 * 收到 server 的 `welcome` 后补发对方没收到的部分，收到 `ack` 后才丢掉整个任务。被 server 拒绝（`REJECT_CODE`）时退出。
 * 由 server 执行的工具调用（`call`）不进发件箱，由 `calls.ts` 记着，同样在 `welcome` 之后重发。
 * 每次任务有哪些工具、系统提示词里有哪些功能的段落、开始前要准备什么，都在 `features.ts` 里按功能登记。
 */
import { arch, hostname, platform } from "node:os";
import { parseArgs } from "node:util";
import {
  type Done,
  type EventMessage,
  type Hello,
  type Job,
  type JobEvent,
  PROTOCOL_VERSION,
  REJECT_CODE,
  type RunnerMessage,
  type Steer,
  parseServerMessage,
} from "@minibot/protocol";
// 版本号取自本包的 package.json：Node 直接读它，tsdown 和 bun build 在构建时把它打进产物，三种运行方式得到同一个值。
import pkg from "#package.json" with { type: "json" };
import { receiveAttachments } from "#features/attachments.ts";
import { createCalls } from "#connection/calls.ts";
import {
  isSafeId,
  listBots,
  loadMachine,
  machineFile,
  saveBotName,
  saveMachine,
} from "#machine/home.ts";
import { runnerArgs } from "#cli/launch.ts";
import { ensureLedger, readLedger } from "#machine/ledger.ts";
import { confirmMemory, prepareMemory, readMemory } from "#machine/memory.ts";
import { appendOplog } from "#machine/oplog.ts";
import {
  changedTools,
  type FeatureContext,
  jobTools,
  prepare,
  promptSections,
} from "#features/features.ts";
import { type AgentRun, startAgent } from "#jobs/pi.ts";
import { buildSystemPrompt } from "#jobs/prompt.ts";
import { missingKeyHint, rejectHint } from "#cli/reject.ts";
import { installRunnerService, REJECTED_EXIT_CODE } from "#cli/service.ts";
import { openSession } from "#jobs/sessions.ts";

const { values, tokens } = parseArgs({
  args: runnerArgs(),
  tokens: true,
  options: {
    server: { type: "string" },
    // 注册成服务后，加入密钥来自环境变量文件，不出现在启动命令里。
    key: { type: "string", default: process.env.MINIBOT_JOIN_KEY ?? "" },
    name: { type: "string", default: hostname() },
    host: { type: "boolean", default: false },
    "install-service": { type: "boolean", default: false },
    "service-user": { type: "string" },
    version: { type: "boolean", default: false },
  },
});
if (values.version) {
  console.log(pkg.version);
  process.exit(0);
}
if (!values.server) {
  console.error(
    "缺少 --server。用法：--server URL --key 加入密钥 [--name 机器名] [--install-service]，加入密钥也可以用环境变量 MINIBOT_JOIN_KEY 给。",
  );
  process.exit(1);
}
const serverUrl = values.server.replace(/\/+$/, "");
if (values["install-service"]) {
  const named = tokens.some((t) => t.kind === "option" && t.name === "name");
  process.exit(
    await installRunnerService({
      serverUrl,
      key: values.key,
      name: named ? values.name : undefined,
      user: values["service-user"],
    }),
  );
}
// 密钥读进来以后从环境里去掉，Bot 用 bash 执行的命令不会继承到它。
delete process.env.MINIBOT_JOIN_KEY;
const machine = await loadMachine();
const machineId = machine.id;
// 加入之后由 `welcome` 填上；有它时不再用加入密钥。
let credential = machine.credential;
if (!credential && !values.key) {
  console.error(`runner: ${missingKeyHint(machineFile)}`);
  process.exit(REJECTED_EXIT_CODE);
}
await ensureLedger();

type Steered = { text: string; images: { mime: string; data: string }[] };
type Running = {
  botId: string;
  // 收到的 `job`：插话带附件时要用它的令牌和模型。
  job: Job;
  outbox: (EventMessage | Done)[];
  seq: number;
  run?: AgentRun;
  // 任务还在准备（读会话、台账）时收到的插话和停止，准备好后再处理。
  early: Steered[];
  // 插话按收到的顺序交给模型：带附件的要先下载，后面的插话排在它后面。
  steering: Promise<void>;
  aborted: boolean;
  // 已经发出 `done`，只等 `ack`。
  ended: boolean;
  // 开始时记着的「已同步」的记忆，和 `done` 里报回的记忆：收到 `ack` 时交给 `confirmMemory`。
  memorySynced?: string | undefined;
  memoryReported?: string;
};
const jobs = new Map<string, Running>();
// 进程收到了终止信号，正在退出。这时被停掉的任务不是成员点的「停止」，上报成失败并写明原因。
let exiting = false;
let ws: WebSocket | undefined;
let ready = false;
let retryMs = 1000;

function send(msg: RunnerMessage): boolean {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(msg));
  return true;
}

// 收到 `welcome` 之前不发：那时 server 还没有确认这条连接。
const calls = createCalls((msg) => ready && send(msg));

function emit(
  jobId: string,
  msg: { type: "event"; event: JobEvent } | Omit<Done, "jobId" | "seq">,
) {
  const job = jobs.get(jobId);
  if (!job) return;
  const full = { ...msg, jobId, seq: ++job.seq } as EventMessage | Done;
  if (full.type === "done") job.ended = true;
  job.outbox.push(full);
  if (ready) send(full);
}

async function runJob(job: Job, state: Running) {
  const ledgerBefore = await readLedger();
  const busy = [...jobs].some(
    ([id, other]) => id !== job.jobId && other.botId === job.bot.id && !other.ended,
  );
  const memoryAtStart = await prepareMemory(job.bot.id, job.botMemory, busy);
  state.memorySynced = memoryAtStart.synced;
  await saveBotName(job.bot.id, job.bot.name);
  const session = await openSession(job.bot.id, job.sessionId);
  const ctx: FeatureContext = {
    job,
    serverUrl,
    call: (tool, args, signal) => calls.request(job.jobId, tool, args, signal),
  };
  const prepared = await prepare(ctx);
  if (state.aborted) return emit(job.jobId, { type: "done", status: "cancelled" });
  const systemPrompt = buildSystemPrompt({
    machine: job.machineName ?? values.name,
    bot: job.bot,
    memory: job.teamMemory,
    ledger: ledgerBefore,
    botMemory: memoryAtStart.text,
    bots: await listBots(),
    sections: promptSections(ctx),
  });
  state.run = startAgent({
    serverUrl,
    token: job.token,
    model: job.model,
    ...(job.thinking && { thinking: job.thinking }),
    systemPrompt,
    session,
    tools: jobTools(ctx),
    nextTools: () => changedTools(ctx),
    prompt: prepared.text ? `${job.prompt}\n\n${prepared.text}` : job.prompt,
    images: prepared.images,
    onEvent: (event) => emit(job.jobId, { type: "event", event }),
    onToolEnd: (name, args, ok) => appendOplog(job.bot.id, job.sessionId, name, args, ok),
  });
  for (const { text, images } of state.early) state.run.steer(text, images);
  const finished = await state.run.done;
  const result = exiting
    ? { status: "failed" as const, error: "runner 被结束，任务中断" }
    : finished;
  const ledger = await readLedger();
  // 和下发的主本比：开始时保留了本地没报回的修改时，即使这次没改也要报回。
  const memory = await readMemory(job.bot.id);
  if (memory !== job.botMemory) state.memoryReported = memory;
  emit(job.jobId, {
    type: "done",
    ...result,
    ...(ledger !== ledgerBefore ? { ledger } : {}),
    ...(memory !== job.botMemory ? { memory } : {}),
  });
}

function startJob(job: Job) {
  if (jobs.has(job.jobId)) return;
  const state: Running = {
    botId: job.bot.id,
    job,
    outbox: [],
    seq: 0,
    early: [],
    steering: Promise.resolve(),
    aborted: false,
    ended: false,
  };
  jobs.set(job.jobId, state);
  if (!isSafeId(job.bot.id) || !isSafeId(job.sessionId))
    return emit(job.jobId, {
      type: "done",
      status: "failed",
      error: "Bot 或会话的 id 含有不允许的字符",
    });
  // runJob 内部出错（如数据目录不可写）也要报 done，否则 server 上的任务永远是执行中。
  runJob(job, state).catch((error: Error) =>
    emit(job.jobId, { type: "done", status: "failed", error: error.message }),
  );
}

// 插话带的附件（D7）先下载，说明接在插话后面；`receiveAttachments` 不会抛错，下载失败的写在说明里。
function steer(msg: Steer) {
  const job = jobs.get(msg.jobId);
  if (!job) return;
  job.steering = job.steering.then(async () => {
    let steered: Steered = { text: msg.text, images: [] };
    if (msg.attachments?.length) {
      const extra = await receiveAttachments(
        serverUrl,
        job.job.token,
        job.job.model,
        msg.attachments,
        true,
      );
      steered = { text: `${msg.text}\n\n${extra.text}`, images: extra.images };
    }
    if (job.run) job.run.steer(steered.text, steered.images);
    else job.early.push(steered);
  });
}

async function onMessage(text: string) {
  const msg = parseServerMessage(text);
  if (!msg) return console.error(`runner: 收到无法识别的消息：${text.slice(0, 200)}`);
  if (msg.type === "welcome") {
    if (msg.credential && !credential) {
      try {
        await saveMachine(machineId, msg.credential);
      } catch (error) {
        // 存不下凭证，下次启动就只能再作为一台新机器加入：现在就停下，让人先把数据目录修好。
        console.error(
          `runner: 已加入 server，但机器凭证写不进 ${machineFile}：${(error as Error).message}。修好数据目录的权限后删掉网页上新出现的这台机器，再重新启动 runner。`,
        );
        process.exit(REJECTED_EXIT_CODE);
      }
      credential = msg.credential;
      console.log(`runner: 已作为新机器加入，机器凭证存在 ${machineFile}，以后用它连接`);
    }
    for (const [jobId, job] of jobs) {
      const acked = msg.acked[jobId] ?? 0;
      job.outbox = job.outbox.filter((m) => m.seq > acked);
      for (const m of job.outbox) send(m);
    }
    ready = true;
    retryMs = 1000;
    calls.resend();
    console.log("runner: 已连接", serverUrl);
  } else if (msg.type === "job") startJob(msg);
  else if (msg.type === "steer") steer(msg);
  else if (msg.type === "abort") {
    const job = jobs.get(msg.jobId);
    if (job) job.aborted = true;
    job?.run?.abort();
  } else if (msg.type === "ack") {
    const job = jobs.get(msg.jobId);
    jobs.delete(msg.jobId);
    if (job?.memoryReported !== undefined)
      confirmMemory(job.botId, job.memorySynced, job.memoryReported).catch((error: Error) =>
        console.error(`runner: 记下 Bot ${job.botId} 已同步的记忆失败：${error.message}`),
      );
  } else if (msg.type === "result") calls.settle(msg);
}

async function connect() {
  ready = false;
  const hello: Hello = {
    type: "hello",
    protocol: PROTOCOL_VERSION,
    ...(credential ? { credential } : { joinKey: values.key }),
    machineId,
    name: values.name,
    os: platform(),
    arch: arch(),
    version: pkg.version,
    host: values.host,
    running: [...jobs.keys()],
    ledger: await readLedger(),
  };
  // Node 22 和 Bun 都自带 WebSocket 客户端，runner 不需要 ws 这个依赖。
  const socket = new WebSocket(new URL("/ws/runner", serverUrl.replace(/^http/, "ws")));
  ws = socket;
  socket.addEventListener("open", () => socket.send(JSON.stringify(hello)));
  socket.addEventListener("message", (e) => void onMessage(String(e.data)));
  socket.addEventListener("close", (e) => {
    if (ws !== socket) return;
    ready = false;
    if (e.code === REJECT_CODE) {
      console.error(`runner: server 拒绝连接：${e.reason}`);
      const hint = rejectHint(e.reason, machineFile);
      if (hint) console.error(`runner: ${hint}`);
      process.exit(REJECTED_EXIT_CODE);
    }
    console.error(`runner: 连接断开，${retryMs / 1000} 秒后重连${e.reason ? `：${e.reason}` : ""}`);
    setTimeout(() => void connect(), retryMs);
    retryMs = Math.min(retryMs * 2, 30_000);
  });
}

// 收到终止信号时先停掉执行中的任务。bash 工具启动的命令各自成一个进程组，不会随 runner 退出而结束：
// 不停掉的话，正在执行的命令会留在机器上，输出没有人读，任务在 server 那边也已经算失败了。
// 已经返回的命令留在后台的进程不受影响。
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    exiting = true;
    for (const job of jobs.values()) job.run?.abort();
    // 结束进程组的信号在上面已经发出。留一点时间让它生效、让任务的结束状态发给 server 再退出；
    // 没来得及发出去也不要紧，runner 再连上时 server 会把它不再报告的任务标成失败。
    setTimeout(() => process.exit(0), 500);
  });

await connect();
