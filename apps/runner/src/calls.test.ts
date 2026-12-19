import assert from "node:assert/strict";
import { test } from "node:test";
import type { Call } from "@minibot/protocol";
import { createCalls } from "./calls.ts";

// 取第 i 项。这里取的都是前面已经发出的 call，没有时抛错。
function nth<T>(items: readonly T[], i: number): T {
  const item = items[i];
  if (item === undefined) throw new Error(`没有第 ${i} 项`);
  return item;
}

// 假的连接：`online` 为 false 时发不出去，发出去的都记在 `sent` 里。
function link(timeoutMs?: number) {
  const state = { online: true, sent: [] as Call[] };
  const calls = createCalls((msg) => {
    if (state.online) state.sent.push(msg);
    return state.online;
  }, timeoutMs);
  return { state, calls };
}

test("发出 call，等到 result 后返回内容", async () => {
  const { state, calls } = link();
  const run = calls.request("j1", "routine", { action: "list" });
  assert.equal(state.sent.length, 1);
  const { callId, ...rest } = nth(state.sent, 0);
  assert.deepEqual(rest, { type: "call", jobId: "j1", tool: "routine", args: { action: "list" } });
  calls.settle({ type: "result", callId, ok: true, content: "没有例行任务" });
  assert.equal((await run).content, "没有例行任务");
});

test("同时进行的调用各自对应自己的 result", async () => {
  const { state, calls } = link();
  const first = calls.request("j1", "routine", { action: "list" });
  const second = calls.request("j2", "routine", { action: "delete", id: "r1" });
  assert.notEqual(nth(state.sent, 0).callId, nth(state.sent, 1).callId);
  calls.settle({ type: "result", callId: nth(state.sent, 1).callId, ok: true, content: "已删除" });
  calls.settle({ type: "result", callId: nth(state.sent, 0).callId, ok: true, content: "两条" });
  assert.equal((await first).content, "两条");
  assert.equal((await second).content, "已删除");
});

test("server 回失败时抛错，错误信息是 server 给的原因", async () => {
  const { state, calls } = link();
  const run = calls.request("j1", "routine", { action: "delete", id: "r9" });
  calls.settle({
    type: "result",
    callId: nth(state.sent, 0).callId,
    ok: false,
    error: "没有这条例行任务",
  });
  await assert.rejects(run, { message: "没有这条例行任务" });
});

test("任务被停止时不再等，之后到的 result 被丢掉", async () => {
  const { state, calls } = link();
  const abort = new AbortController();
  const run = calls.request("j1", "routine", { action: "list" }, abort.signal);
  abort.abort();
  await assert.rejects(run, { message: "已停止" });
  calls.settle({ type: "result", callId: nth(state.sent, 0).callId, ok: true, content: "晚了" });
  // 重连后也不再补发
  calls.resend();
  assert.equal(state.sent.length, 1);

  await assert.rejects(calls.request("j1", "routine", { action: "list" }, abort.signal), {
    message: "已停止",
  });
  assert.equal(state.sent.length, 1);
});

test("断线时先不发，重新连上后发出并拿到结果", async () => {
  const { state, calls } = link();
  state.online = false;
  const run = calls.request("j1", "routine", { action: "list" });
  assert.equal(state.sent.length, 0);
  state.online = true;
  calls.resend();
  assert.equal(state.sent.length, 1);
  calls.settle({ type: "result", callId: nth(state.sent, 0).callId, ok: true, content: "一条" });
  assert.equal((await run).content, "一条");
});

test("发出后断线，重连时用同一个 callId 再发一遍", async () => {
  const { state, calls } = link();
  const run = calls.request("j1", "routine", { action: "list" });
  calls.resend();
  assert.equal(state.sent.length, 2);
  assert.deepEqual(state.sent[1], state.sent[0]);
  calls.settle({ type: "result", callId: nth(state.sent, 0).callId, ok: true, content: "一条" });
  // server 对重发的那条也回了一次，第二条 result 被丢掉
  calls.settle({ type: "result", callId: nth(state.sent, 0).callId, ok: true, content: "一条" });
  assert.equal((await run).content, "一条");
  calls.resend();
  assert.equal(state.sent.length, 2);
});

test("超时：没发出去的说明没有执行，发出去的说明不确定", async () => {
  const offline = link(30);
  offline.state.online = false;
  await assert.rejects(
    offline.calls.request("j1", "routine", { action: "list" }),
    /连接断开.*这次操作没有执行/,
  );
  // 超时之后重新连上，不再补发
  offline.state.online = true;
  offline.calls.resend();
  assert.equal(offline.state.sent.length, 0);

  const silent = link(30);
  await assert.rejects(
    silent.calls.request("j1", "routine", { action: "list" }),
    /没有回应.*不确定/,
  );

  // 断线前发出过一次，重连一直没成功：仍然算不确定
  const dropped = link(30);
  const run = dropped.calls.request("j1", "routine", { action: "list" });
  dropped.state.online = false;
  dropped.calls.resend();
  await assert.rejects(run, /没有回应.*不确定/);
});

test("连接工具的调用等得更久（按种类定上限），结果里的新工具清单原样带回", async () => {
  const sent: Call[] = [];
  const calls = createCalls((msg) => (sent.push(msg), true), 20, { mcp_tool: 200 });
  const routine = calls.request("j1", "routine", { action: "list" });
  const tool = calls.request("j1", "mcp_tool", { name: "mcp__a__b", arguments: {} });
  await assert.rejects(routine, /server 在 0 秒内没有回应/);
  await new Promise((r) => setTimeout(r, 50));
  const mcpTools = [
    {
      name: "mcp__a__b",
      connectionId: "c",
      description: "",
      parameters: {},
      connection: "a",
      tool: "b",
    },
  ];
  calls.settle({ type: "result", callId: sent[1]!.callId, ok: true, content: "好", mcpTools });
  assert.deepEqual(await tool, { content: "好", mcpTools });
});
