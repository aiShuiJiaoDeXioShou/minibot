import assert from "node:assert/strict";
import { test } from "node:test";
import { PROTOCOL_VERSION, parseRunnerMessage, parseServerMessage } from "./index.ts";

const hello = {
  type: "hello",
  protocol: PROTOCOL_VERSION,
  key: "k",
  machineId: "m1",
  name: "file-server",
  os: "linux",
  arch: "x64",
  version: "0.0.0",
  host: false,
  running: ["j1"],
  ledger: "",
};

test("parseRunnerMessage 接受字段齐全的 hello、event、done", () => {
  assert.deepEqual(parseRunnerMessage(JSON.stringify(hello)), hello);
  const event = { type: "event", jobId: "j1", seq: 1, event: { kind: "delta", text: "你好" } };
  assert.deepEqual(parseRunnerMessage(JSON.stringify(event)), event);
  const tool = { ...event, event: { kind: "tool_start", id: "t", name: "bash", args: { a: 1 } } };
  assert.deepEqual(parseRunnerMessage(JSON.stringify(tool)), tool);
  const done = { type: "done", jobId: "j1", seq: 2, status: "succeeded", ledger: "# 台账" };
  assert.deepEqual(parseRunnerMessage(JSON.stringify(done)), done);
});

test("parseRunnerMessage 拒绝缺字段、类型不对和不认识的消息", () => {
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, name: 1 })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, running: [1] })), undefined);
  const event = { type: "event", jobId: "j1", seq: -1, event: { kind: "delta", text: "" } };
  assert.equal(parseRunnerMessage(JSON.stringify(event)), undefined);
  const badKind = { ...event, seq: 1, event: { kind: "toString", text: "" } };
  assert.equal(parseRunnerMessage(JSON.stringify(badKind)), undefined);
  const done = { type: "done", jobId: "j1", seq: 2, status: "running" };
  assert.equal(parseRunnerMessage(JSON.stringify(done)), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ type: "constructor" })), undefined);
  assert.equal(parseRunnerMessage("null"), undefined);
  assert.equal(parseRunnerMessage("不是 JSON"), undefined);
});

test("parseServerMessage 校验 job 的嵌套字段", () => {
  const job = {
    type: "job",
    jobId: "j1",
    sessionId: "t1",
    token: "x",
    bot: { id: "b1", name: "主机", prompt: "" },
    model: { provider: "deepseek", id: "deepseek-chat", contextWindow: 64000, api: "x" },
    memory: "",
    prompt: "看看磁盘",
  };
  assert.deepEqual(parseServerMessage(JSON.stringify(job)), job);
  assert.equal(parseServerMessage(JSON.stringify({ ...job, bot: { id: "b1" } })), undefined);
  assert.deepEqual(parseServerMessage('{"type":"welcome","acked":{"j1":3}}'), {
    type: "welcome",
    acked: { j1: 3 },
  });
  assert.equal(parseServerMessage('{"type":"welcome","acked":{"j1":"3"}}'), undefined);
});

const call = (args: unknown) =>
  JSON.stringify({ type: "call", jobId: "j1", callId: "c1", tool: "routine", args });

test("parseRunnerMessage 接受 routine 的四种动作", () => {
  const cron = { cron: "0 9 * * 1-5", timezone: "Asia/Shanghai" };
  for (const args of [
    { action: "create", name: "巡检", instruction: "查磁盘", schedule: cron, webhook: false },
    { action: "create", name: "告警", instruction: "排查", webhook: true },
    {
      action: "create",
      name: "提醒",
      instruction: "提醒续费",
      schedule: { at: "2027-01-05T09:00:00" },
      webhook: true,
    },
    { action: "list" },
    { action: "update", id: "r1", instruction: "查磁盘和内存" },
    { action: "update", id: "r1", schedule: null, webhook: true },
    { action: "update", id: "r1", schedule: cron },
    { action: "delete", id: "r1" },
  ])
    assert.deepEqual(parseRunnerMessage(call(args)), {
      type: "call",
      jobId: "j1",
      callId: "c1",
      tool: "routine",
      args,
    });
});

test("parseRunnerMessage 拒绝字段不对的 call", () => {
  const create = { action: "create", name: "巡检", instruction: "查磁盘", webhook: true };
  for (const args of [
    undefined,
    "list",
    {},
    { action: "run" },
    { action: "toString" },
    { ...create, name: " " },
    { ...create, instruction: 1 },
    { ...create, webhook: "true" },
    // 没有任何触发方式
    { ...create, webhook: false },
    { action: "create", name: "巡检", instruction: "查磁盘" },
    // 定时触发：cron 和 at 只能有一个，都不能为空
    { ...create, schedule: {} },
    { ...create, schedule: null },
    { ...create, schedule: "0 9 * * *" },
    { ...create, schedule: { cron: "" } },
    { ...create, schedule: { cron: "0 9 * * *", at: "2027-01-05T09:00:00" } },
    { ...create, schedule: { cron: "0 9 * * *", timezone: 8 } },
    { ...create, schedule: { at: 1767574800 } },
    { action: "update" },
    { action: "update", id: "" },
    { action: "update", id: "r1", name: "" },
    { action: "update", id: "r1", schedule: { timezone: "Asia/Shanghai" } },
    { action: "update", id: "r1", webhook: 0 },
    { action: "delete" },
    { action: "delete", id: 1 },
  ])
    assert.equal(parseRunnerMessage(call(args)), undefined, JSON.stringify(args));

  const ok = JSON.parse(call({ action: "list" }));
  assert.equal(parseRunnerMessage(JSON.stringify({ ...ok, tool: "bash" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...ok, callId: "" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...ok, jobId: undefined })), undefined);
});

test("parseServerMessage 校验 result：成功带 content，失败带 error", () => {
  const ok = { type: "result", callId: "c1", ok: true, content: "已创建" };
  assert.deepEqual(parseServerMessage(JSON.stringify(ok)), ok);
  const failed = { type: "result", callId: "c1", ok: false, error: "没有这条例行任务" };
  assert.deepEqual(parseServerMessage(JSON.stringify(failed)), failed);

  for (const bad of [
    { type: "result", callId: "c1", ok: true },
    { type: "result", callId: "c1", ok: true, error: "x" },
    { type: "result", callId: "c1", ok: false, content: "x" },
    { type: "result", callId: "c1", ok: "true", content: "x" },
    { type: "result", callId: "c1", content: "x" },
    { type: "result", callId: "", ok: true, content: "x" },
    { type: "result", ok: true, content: "x" },
  ])
    assert.equal(parseServerMessage(JSON.stringify(bad)), undefined, JSON.stringify(bad));
  // call 只能由 runner 发，result 只能由 server 发
  assert.equal(parseRunnerMessage(JSON.stringify(ok)), undefined);
  assert.equal(parseServerMessage(call({ action: "list" })), undefined);
});
