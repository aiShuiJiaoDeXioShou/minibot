import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClientMessage, ServerEvent } from "@minibot/protocol/api";
import { createEvents, parseClientMessage, type WebClient } from "./events.ts";
import { FakeSocket } from "#testing/runner.ts";

const boss = { id: "u1", name: "老板", email: "boss@example.com" };
const wang = { id: "u2", name: "小王", email: "wang@example.com" };
// 处理函数是异步调用的，要等几轮微任务。
const settled = () => new Promise((r) => setImmediate(r));

function open(events: ReturnType<typeof createEvents>, client: WebClient) {
  const ws = new FakeSocket();
  events.attach(ws.asWebSocket(), client);
  return ws;
}

test("网页发来的消息：字段齐全的才认", () => {
  const answer = { type: "login.answer", loginId: "l1", value: "sk-123" };
  assert.deepEqual(parseClientMessage(JSON.stringify(answer)), answer);
  // 多余的字段不带进去。
  assert.deepEqual(parseClientMessage(JSON.stringify({ ...answer, extra: 1 })), answer);
  assert.deepEqual(parseClientMessage(JSON.stringify({ ...answer, value: "" })), {
    ...answer,
    value: "",
  });
  const cancel = { type: "login.cancel", loginId: "l1" };
  assert.deepEqual(parseClientMessage(JSON.stringify({ ...cancel, value: "x" })), cancel);

  const bad: unknown[] = [
    "不是 JSON",
    null,
    [answer],
    { type: "login.answer", loginId: "l1" },
    { type: "login.answer", loginId: "l1", value: 42 },
    { type: "login.answer", loginId: "", value: "x" },
    { type: "login.answer", loginId: "l".repeat(101), value: "x" },
    { type: "login.answer", loginId: "l1", value: "x".repeat(10_001) },
    { type: "login.cancel" },
    { type: "message", loginId: "l1" },
    { type: "constructor", loginId: "l1" },
  ];
  for (const message of bad)
    assert.equal(
      parseClientMessage(typeof message === "string" ? message : JSON.stringify(message)),
      undefined,
      JSON.stringify(message),
    );
});

test("publish 发给所有连接，publishTo 只发给一个登录会话的连接", () => {
  const events = createEvents();
  const tab1 = open(events, { sessionId: "s1", member: boss });
  const tab2 = open(events, { sessionId: "s1", member: boss });
  const phone = open(events, { sessionId: "s2", member: boss });
  const other = open(events, { sessionId: "s3", member: wang });

  const changed: ServerEvent = { type: "changed", resource: "bots" };
  events.publish(changed);
  const step: ServerEvent = {
    type: "login",
    loginId: "l1",
    providerId: "deepseek",
    step: { kind: "prompt", message: "API key", secret: true },
  };
  events.publishTo("s1", step);
  events.publishTo("没有这个会话", step);

  assert.deepEqual(tab1.sent, [changed, step]);
  assert.deepEqual(tab2.sent, [changed, step]);
  assert.deepEqual(phone.sent, [changed]);
  assert.deepEqual(other.sent, [changed]);

  // 关掉的连接不再收到事件。
  tab2.close();
  events.publish(changed);
  assert.equal(tab1.sent.length, 3);
  assert.equal(tab2.sent.length, 2);
});

test("closeSession 关掉这个登录会话的全部连接，别的不受影响", () => {
  const events = createEvents();
  const tab1 = open(events, { sessionId: "s1", member: boss });
  const tab2 = open(events, { sessionId: "s1", member: boss });
  const other = open(events, { sessionId: "s2", member: wang });
  events.closeSession("s1");
  assert.deepEqual([tab1.closed?.code, tab2.closed?.code, other.closed], [4401, 4401, undefined]);
  events.publish({ type: "changed", resource: "members" });
  assert.deepEqual([tab1.sent.length, tab2.sent.length, other.sent.length], [0, 0, 1]);
});

test("网页发来的消息校验后交给登记的处理函数，带着是谁发的", async () => {
  const events = createEvents();
  const seen: [ClientMessage, WebClient][] = [];
  events.handle("login.answer", (message, from) => void seen.push([message, from]));
  const ws = open(events, { sessionId: "s1", member: boss });

  ws.receive({ type: "login.answer", loginId: "l1", value: "sk-123", extra: true });
  // 没有处理函数的、格式不对的都丢掉，不回复。
  ws.receive({ type: "login.cancel", loginId: "l1" });
  ws.receive({ type: "login.answer", loginId: "l1" });
  ws.receive("{");
  await settled();

  assert.deepEqual(seen, [
    [
      { type: "login.answer", loginId: "l1", value: "sk-123" },
      { sessionId: "s1", member: boss },
    ],
  ]);
  assert.deepEqual(ws.sent, []);
  assert.equal(ws.closed, undefined);
});

test("处理函数抛错或返回失败的 Promise 时只打印，连接还能接着用", async () => {
  const events = createEvents();
  let calls = 0;
  events.handle("login.answer", () => {
    calls += 1;
    throw new Error("同步抛的");
  });
  events.handle("login.cancel", async () => {
    calls += 1;
    throw new Error("异步抛的");
  });
  const ws = open(events, { sessionId: "s1", member: boss });
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args) => logged.push(args);
  try {
    ws.receive({ type: "login.answer", loginId: "l1", value: "x" });
    ws.receive({ type: "login.cancel", loginId: "l1" });
    await settled();
    // 连接出错时不能有未处理的 error 事件。
    ws.emit("error", new Error("网络断了"));
  } finally {
    console.error = original;
  }
  assert.equal(calls, 2);
  assert.equal(logged.length, 2);
  events.publish({ type: "changed", resource: "memory" });
  assert.deepEqual(ws.sent, [{ type: "changed", resource: "memory" }]);
});
