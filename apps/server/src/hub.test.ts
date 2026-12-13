import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { PROTOCOL_VERSION, REJECT_CODE } from "@minibot/protocol";
import type { WebSocket } from "ws";
import { type CallSource, createHub } from "./hub.ts";

class FakeSocket extends EventEmitter {
  sent: any[] = [];
  closed?: { code: number; reason: string };
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
    this.emit("close");
  }
  receive(msg: unknown) {
    this.emit("message", JSON.stringify(msg));
  }
}

const hello = {
  type: "hello",
  protocol: PROTOCOL_VERSION,
  key: "k",
  machineId: "m1",
  name: "主机",
  os: "linux",
  arch: "x64",
  version: "0",
  host: true,
  running: [],
  ledger: "# 台账",
};

function connect(hub: ReturnType<typeof createHub>, msg: unknown = hello) {
  const ws = new FakeSocket();
  // 测试只用到 send、close 和事件，FakeSocket 没有实现 WebSocket 的其余成员。
  hub.attach(ws as unknown as WebSocket);
  ws.receive(msg);
  return ws;
}

const input = {
  machineId: "m1",
  sessionId: "t1",
  bot: { id: "b1", name: "主机", prompt: "" },
  model: { provider: "p", id: "m", contextWindow: 1000 },
  memory: "",
  prompt: "hi",
};

test("加入密钥或协议版本不对时拒绝连接", () => {
  const hub = createHub("k");
  assert.equal(connect(hub, { ...hello, key: "x" }).closed?.code, REJECT_CODE);
  assert.equal(connect(hub, { ...hello, protocol: 99 }).closed?.code, REJECT_CODE);
  assert.equal(connect(hub, { type: "event" }).closed?.code, REJECT_CODE);
  assert.equal(hub.machines().length, 0);
});

test("事件按 seq 去重，done 之后回 ack 并收回令牌", () => {
  const ledgers: string[] = [];
  const memories: string[][] = [];
  const hub = createHub("k", {
    onLedger: (_, l) => ledgers.push(l),
    onMemory: (botId, m) => memories.push([botId, m]),
  });
  const ws = connect(hub);
  assert.deepEqual(ws.sent[0], { type: "welcome", acked: {} });
  const jobId = hub.startJob(input)!;
  const job = hub.job(jobId)!;
  assert.equal(ws.sent[1].type, "job");
  assert.ok(hub.authorize(job.token));

  const start = { kind: "tool_start", id: "c1", name: "bash", args: {} };
  ws.receive({ type: "event", jobId, seq: 1, event: start });
  ws.receive({ type: "event", jobId, seq: 1, event: start });
  const end = { kind: "tool_end", id: "c1", ok: true, output: "ok" };
  ws.receive({ type: "event", jobId, seq: 2, event: end });
  ws.receive({ type: "event", jobId, seq: 3, event: { kind: "text", text: "完成" } });
  ws.receive({
    type: "done",
    jobId,
    seq: 4,
    status: "succeeded",
    ledger: "# 台账",
    memory: "记住",
  });

  assert.deepEqual(job.parts, [
    { type: "tool", id: "c1", name: "bash", args: {}, ok: true, output: "ok" },
    { type: "text", text: "完成" },
  ]);
  assert.equal(job.status, "succeeded");
  assert.deepEqual(ws.sent.at(-1), { type: "ack", jobId });
  assert.equal(hub.authorize(job.token), undefined);
  assert.deepEqual(ledgers, ["# 台账", "# 台账"]);
  assert.deepEqual(memories, [["b1", "记住"]]);
});

test("重连时 welcome 带回已收到的 seq，没再报告的任务标为失败", () => {
  const hub = createHub("k");
  const first = connect(hub);
  const kept = hub.startJob(input)!;
  const lost = hub.startJob(input)!;
  first.receive({ type: "event", jobId: kept, seq: 1, event: { kind: "delta", text: "a" } });

  const second = connect(hub, { ...hello, running: [kept, "unknown"] });
  assert.equal(first.closed?.code, REJECT_CODE);
  assert.deepEqual(second.sent[0], { type: "welcome", acked: { [kept]: 1, unknown: 0 } });
  assert.equal(hub.job(kept)?.status, "running");
  assert.equal(hub.job(lost)?.status, "failed");
  assert.equal(hub.machines().length, 1);
});

test("机器不在线时不创建任务", () => {
  assert.equal(createHub("k").startJob(input), undefined);
});

test("同一个 Bot 的同一个会话，每个任务给上游的会话标识相同；换了会话或 Bot 就不同", () => {
  const hub = createHub("k");
  connect(hub);
  const session = (over: Partial<typeof input>) =>
    hub.authorize(hub.job(hub.startJob({ ...input, ...over })!)!.token)!.session;
  const first = session({});
  assert.match(first, /^[0-9a-f]{32}$/);
  assert.equal(session({}), first);
  assert.notEqual(session({ sessionId: "t2" }), first);
  assert.notEqual(session({ bot: { ...input.bot, id: "b2" } }), first);
});

const routineCall = (jobId: string, callId = "c1") => ({
  type: "call",
  jobId,
  callId,
  tool: "routine",
  args: { action: "create", name: "巡检", instruction: "查磁盘", webhook: true },
});
// 处理函数是异步的，result 要等几轮微任务之后才发出。
const settled = () => new Promise((r) => setImmediate(r));

test("call 交给处理函数，结果用 result 发回", async () => {
  const seen: [CallSource, unknown][] = [];
  const hub = createHub("k", {
    onRoutine: async (source, args) => {
      seen.push([source, args]);
      return "已创建，链接 http://s/hook/abc";
    },
  });
  const ws = connect(hub);
  const jobId = hub.startJob(input)!;
  const msg = routineCall(jobId);
  ws.receive(msg);
  await settled();
  assert.deepEqual(seen, [[{ jobId, machineId: "m1", botId: "b1", sessionId: "t1" }, msg.args]]);
  assert.deepEqual(ws.sent.at(-1), {
    type: "result",
    callId: "c1",
    ok: true,
    content: "已创建，链接 http://s/hook/abc",
  });
});

test("同一个 callId 重发时不再执行，回的是第一次的结果", async () => {
  const runs: ((content: string) => void)[] = [];
  const hub = createHub("k", { onRoutine: () => new Promise((r) => runs.push(r)) });
  const first = connect(hub);
  const jobId = hub.startJob(input)!;
  first.receive(routineCall(jobId));
  // 处理函数还没返回时 runner 断线重连，在新连接上重发
  const second = connect(hub, { ...hello, running: [jobId] });
  second.receive(routineCall(jobId));
  await settled();
  assert.equal(runs.length, 1);
  runs[0]("已创建");
  await settled();
  // 结果已经有了之后再重发一次；换一个 callId 才是一次新的调用
  second.receive(routineCall(jobId));
  second.receive(routineCall(jobId, "c2"));
  await settled();
  assert.equal(runs.length, 2);
  runs[1]("又建了一条");
  await settled();

  assert.deepEqual(
    second.sent.filter((m) => m.type === "result").map((m) => [m.callId, m.content]),
    [
      ["c1", "已创建"],
      ["c1", "已创建"],
      ["c2", "又建了一条"],
    ],
  );
});

test("没有处理函数、处理函数抛错时回失败的 result", async () => {
  const bare = createHub("k");
  const ws = connect(bare);
  ws.receive(routineCall(bare.startJob(input)!));
  await settled();
  assert.deepEqual(ws.sent.at(-1), {
    type: "result",
    callId: "c1",
    ok: false,
    error: "server 还不支持例行任务",
  });

  let mode = "reject";
  const hub = createHub("k", {
    onRoutine: () => {
      if (mode === "throw") throw new Error("cron 写得不对");
      return Promise.reject(mode === "reject" ? new Error("数据库连不上") : "不是 Error");
    },
  });
  const failing = connect(hub);
  const jobId = hub.startJob(input)!;
  const errors: string[] = [];
  for (mode of ["reject", "throw", "string"]) {
    failing.receive(routineCall(jobId, mode));
    await settled();
    const last = failing.sent.at(-1);
    assert.deepEqual([last.type, last.callId, last.ok], ["result", mode, false]);
    errors.push(last.error);
  }
  assert.deepEqual(errors, ["数据库连不上", "cron 写得不对", "不是 Error"]);
  assert.equal(hub.job(jobId)?.status, "running");
});

test("任务已结束、不存在或在别的机器上时拒绝 call", async () => {
  let runs = 0;
  const hub = createHub("k", {
    onRoutine: async () => {
      runs += 1;
      return "ok";
    },
  });
  const ws = connect(hub);
  const other = connect(hub, { ...hello, machineId: "m2" });
  const jobId = hub.startJob(input)!;
  const rejected = { type: "result", ok: false, error: "任务已经结束或不存在，不能再调用 routine" };

  other.receive(routineCall(jobId, "别的机器"));
  ws.receive(routineCall("unknown", "不存在"));
  ws.receive({ type: "done", jobId, seq: 1, status: "succeeded" });
  ws.receive(routineCall(jobId, "已结束"));
  await settled();

  assert.deepEqual(other.sent.at(-1), { ...rejected, callId: "别的机器" });
  assert.deepEqual(ws.sent.slice(-2), [
    { ...rejected, callId: "不存在" },
    { ...rejected, callId: "已结束" },
  ]);
  assert.equal(runs, 0);
});

test("格式不对的 call 被丢掉，不调用处理函数也不回复", async () => {
  let runs = 0;
  const hub = createHub("k", {
    onRoutine: async () => {
      runs += 1;
      return "ok";
    },
  });
  const ws = connect(hub);
  const jobId = hub.startJob(input)!;
  const before = ws.sent.length;
  ws.receive({ ...routineCall(jobId), args: { action: "create", name: "巡检" } });
  ws.receive({ ...routineCall(jobId), tool: "bash" });
  await settled();
  assert.equal(runs, 0);
  assert.equal(ws.sent.length, before);
});
