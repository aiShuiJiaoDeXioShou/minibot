import assert from "node:assert/strict";
import test from "node:test";
import type { Chat } from "@minibot/protocol/api";
import { routineTarget, routineTargetText } from "./routines.ts";

const bot = { chatId: "c-own" };
const chats: Chat[] = [
  { id: "c-own", kind: "bot", botId: "b1" },
  { id: "c-g", kind: "group", name: "巡检" },
];

test("routineTarget：自己的对话、群聊、找不到的对话", () => {
  assert.deepEqual(routineTarget({ chatId: "c-own" }, bot, chats), { kind: "own" });
  assert.deepEqual(routineTarget({ chatId: "c-g" }, bot, chats), {
    kind: "group",
    chatId: "c-g",
    name: "巡检",
  });
  assert.deepEqual(routineTarget({ chatId: "c-x" }, bot, chats), { kind: "gone" });
  // 对话列表还没取到时，自己的对话仍然认得出来。
  assert.deepEqual(routineTarget({ chatId: "c-own" }, bot, undefined), { kind: "own" });
  assert.deepEqual(routineTarget({ chatId: "c-g" }, bot, undefined), { kind: "gone" });
});

test("routineTargetText：三种目标的文字", () => {
  assert.equal(routineTargetText({ kind: "own" }), "自己的对话");
  assert.equal(routineTargetText({ kind: "group", chatId: "c-g", name: "巡检" }), "群聊 # 巡检");
  assert.equal(routineTargetText({ kind: "gone" }), "已删除的对话");
});
