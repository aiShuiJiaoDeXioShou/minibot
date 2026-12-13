import assert from "node:assert/strict";
import { test } from "node:test";
import type { LoginStep } from "@minibot/protocol/api";
import { beginLogin, isFinished, loginAnswered, loginEvent, loginFailed } from "./model-login.ts";

const event = (loginId: string, step: LoginStep) =>
  ({ type: "login", loginId, providerId: "anthropic", step }) as const;

const choose: LoginStep = {
  kind: "choose",
  options: [
    { id: "oauth", label: "用账号登录", hint: "" },
    { id: "apiKey", label: "填 API key", hint: "" },
  ],
};

test("发起时先显示等待，带上指定的接入方式", () => {
  assert.deepEqual(beginLogin("l1", "anthropic", "apiKey"), {
    loginId: "l1",
    providerId: "anthropic",
    method: "apiKey",
    step: { kind: "waiting", message: "正在开始…" },
  });
});

test("只处理自己发起的 loginId", () => {
  const flow = beginLogin("l1", "anthropic");
  assert.equal(loginEvent(flow, event("别人的", choose)), flow);
  assert.deepEqual(loginEvent(flow, event("l1", choose))?.step, choose);
  assert.equal(loginEvent(undefined, event("l1", choose)), undefined);
});

test("回答「选接入方式」时记下方式，并在下一步到来前显示等待", () => {
  const chosen = loginAnswered(
    loginEvent(beginLogin("l1", "anthropic"), event("l1", choose))!,
    "apiKey",
  );
  assert.equal(chosen.method, "apiKey");
  assert.equal(chosen.step.kind, "waiting");

  const prompt: LoginStep = { kind: "prompt", message: "API key", secret: true };
  const answered = loginAnswered(loginEvent(chosen, event("l1", prompt))!, "sk-123");
  // 回答的是密钥，不是接入方式：方式不变。
  assert.equal(answered.method, "apiKey");
  assert.equal(answered.step.kind, "waiting");
});

test("结束之后再到的事件忽略", () => {
  const done = loginEvent(
    beginLogin("l1", "anthropic"),
    event("l1", { kind: "done", message: "已接入" }),
  )!;
  assert.equal(isFinished(done.step), true);
  assert.equal(loginEvent(done, event("l1", choose)), done);
});

test("网页这边失败时变成出错；已经结束或换了一次接入的不变", () => {
  const flow = beginLogin("l1", "anthropic", "oauth");
  const failed = loginFailed(flow, "l1", "机器离线")!;
  assert.deepEqual(failed.step, { kind: "error", message: "机器离线" });
  assert.equal(failed.method, "oauth");
  assert.equal(loginFailed(flow, "上一次的", "晚到的失败"), flow);
  assert.equal(loginFailed(failed, "l1", "又一次"), failed);
  assert.equal(loginFailed(undefined, "l1", "x"), undefined);
});
