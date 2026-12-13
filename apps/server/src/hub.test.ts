import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { PROTOCOL_VERSION, REJECT_CODE } from "@minibot/protocol";
import type { WebSocket } from "ws";
import { createHub } from "./hub.ts";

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
