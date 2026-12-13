import assert from "node:assert/strict";
import { test } from "node:test";
import { type Hello, REJECT_CODE } from "@minibot/protocol";
import { type CallSource, createHub, type Hub } from "./hub.ts";
import { connectRunner, FakeSocket } from "./testing.ts";

const key = "k";

// 这个文件里的 hub 都用加入密钥 "k"；不传 `over` 时是主机 `m1`。
const connect = (hub: Hub, over: Partial<Hello> = {}) => connectRunner(hub, { key, ...over });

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
  assert.equal(connect(hub, { key: "x" }).closed?.code, REJECT_CODE);
  assert.equal(connect(hub, { protocol: 99 }).closed?.code, REJECT_CODE);
  const notHello = new FakeSocket();
  hub.attach(notHello.asWebSocket());
  notHello.receive({ type: "event" });
  assert.equal(notHello.closed?.code, REJECT_CODE);
  assert.equal(hub.machines().length, 0);
});

test("事件按 seq 去重，done 之后回 ack 并收回令牌", () => {
  const ledgers: string[][] = [];
  const memories: string[][] = [];
  const hub = createHub("k", {
    onConnect: (h) => ledgers.push(["hello", h.machineId, h.ledger]),
    onLedger: (machineId, l) => ledgers.push(["done", machineId, l]),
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
    ledger: "# 台账（改过）",
    memory: "记住",
  });

  assert.deepEqual(job.parts, [
    { type: "tool", id: "c1", name: "bash", args: {}, ok: true, output: "ok" },
    { type: "text", text: "完成" },
  ]);
  assert.equal(job.status, "succeeded");
  assert.deepEqual(ws.sent.at(-1), { type: "ack", jobId });
  assert.equal(hub.authorize(job.token), undefined);
  assert.deepEqual(ledgers, [
    ["hello", "m1", "# 台账"],
    ["done", "m1", "# 台账（改过）"],
  ]);
  assert.deepEqual(memories, [["b1", "记住"]]);
});

test("重连时 welcome 带回已收到的 seq，没再报告的任务标为失败", () => {
  const hub = createHub("k");
  const first = connect(hub);
  const kept = hub.startJob(input)!;
  const lost = hub.startJob(input)!;
  first.receive({ type: "event", jobId: kept, seq: 1, event: { kind: "delta", text: "a" } });

  const second = connect(hub, { running: [kept, "unknown"] });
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
  const second = connect(hub, { running: [jobId] });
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
  const other = connect(hub, { machineId: "m2" });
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

test("连上、被新连接接替、断开时各调用一次对应的回调；回调抛错不影响 hub", () => {
  const seen: string[] = [];
  const hub = createHub("k", {
    onConnect: (h) => {
      seen.push(`连上 ${h.machineId}`);
      throw new Error("回调里出错");
    },
    onDisconnect: (machineId) => {
      seen.push(`断开 ${machineId}`);
      throw new Error("回调里出错");
    },
  });
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args) => logged.push(args);
  try {
    const first = connect(hub);
    assert.deepEqual(first.sent[0], { type: "welcome", acked: {} });
    assert.ok(hub.isOnline("m1"));
    // 同一台机器的新连接接替旧的：旧连接的关闭不算断开。
    const second = connect(hub);
    assert.equal(first.closed?.code, REJECT_CODE);
    assert.deepEqual(seen, ["连上 m1", "连上 m1"]);
    second.close();
    assert.deepEqual(seen, ["连上 m1", "连上 m1", "断开 m1"]);
    assert.ok(!hub.isOnline("m1"));
    // 连接出错时不能有未处理的 error 事件。
    connect(hub).emit("error", new Error("网络断了"));
  } finally {
    console.error = original;
  }
  // 三次连上、一次断开，四次回调都抛了错，都只是被打印出来。
  assert.equal(logged.length, 4);
});

test("running 列出执行中的任务；stopBot 发 abort、立即收回令牌，之后的 done 只回 ack", () => {
  const hub = createHub("k");
  const ws = connect(hub);
  const mine = hub.startJob(input)!;
  const other = hub.startJob({ ...input, bot: { ...input.bot, id: "b2" } })!;
  assert.deepEqual(
    hub.running().map((job) => [job.id, job.machineId, job.botId, job.sessionId]),
    [
      [mine, "m1", "b1", "t1"],
      [other, "m1", "b2", "t1"],
    ],
  );
  const token = hub.job(mine)!.token;

  hub.stopBot("b1");
  assert.deepEqual(ws.sent.at(-1), { type: "abort", jobId: mine });
  assert.equal(hub.job(mine)?.status, "cancelled");
  assert.equal(hub.authorize(token), undefined);
  assert.deepEqual(
    hub.running().map((job) => job.id),
    [other],
  );
  ws.receive({ type: "done", jobId: mine, seq: 1, status: "succeeded", memory: "不该再保存" });
  assert.deepEqual(ws.sent.at(-1), { type: "ack", jobId: mine });
  assert.equal(hub.job(mine)?.status, "cancelled");

  // 机器离线时发不了 abort，任务照样标成已停止。
  ws.close();
  hub.stopBot("b2");
  assert.equal(hub.job(other)?.status, "cancelled");
});

test("kick 用拒绝码断开机器，上面的任务标成失败，不调用 onDisconnect", () => {
  const disconnected: string[] = [];
  const hub = createHub("k", { onDisconnect: (machineId) => disconnected.push(machineId) });
  const ws = connect(hub);
  const jobId = hub.startJob(input)!;
  hub.kick("m1", "已移除");
  assert.deepEqual(ws.closed, { code: REJECT_CODE, reason: "已移除" });
  assert.ok(!hub.isOnline("m1"));
  assert.deepEqual([hub.job(jobId)?.status, hub.job(jobId)?.error], ["failed", "已移除"]);
  assert.deepEqual(disconnected, []);
  // 不在线的机器也可以 kick；之后同一个机器 id 还能重新连上。
  hub.kick("m1", "已移除");
  assert.ok(!connect(hub).closed);
});
