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
