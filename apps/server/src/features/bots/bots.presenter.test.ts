import assert from "node:assert/strict";
import { test } from "node:test";
import { presentBot } from "./bots.presenter.ts";
import type { BotRow } from "./bots.repository.ts";

const row: BotRow = {
  id: "b1",
  name: "备份助手",
  machineId: null,
  prompt: "",
  model: null,
  thinking: "off",
  memory: "",
  memoryUpdatedAt: null,
  avatarShape: null,
  avatarColor: null,
  createdAt: new Date("2026-12-19T08:00:00Z"),
};

test("空着的列（机器、模型、头像、记忆的改动时间）不写进结果", () => {
  assert.deepEqual(presentBot(row, { chatId: "c1", running: false }), {
    id: "b1",
    name: "备份助手",
    prompt: "",
    thinking: "off",
    chatId: "c1",
    memory: "",
    running: false,
  });
});

test("有值的列照写，记忆的改动时间转成毫秒；头像两列都有才写", () => {
  const updated = new Date("2026-12-19T09:00:00Z");
  const bot = presentBot(
    {
      ...row,
      machineId: "m1",
      model: "faux/m",
      memoryUpdatedAt: updated,
      avatarShape: "cloud",
      avatarColor: 4,
    },
    { chatId: "c1", running: true },
  );
  assert.deepEqual(
    [bot.machineId, bot.model, bot.memoryUpdatedAt, bot.avatar, bot.running],
    ["m1", "faux/m", updated.getTime(), { shape: "cloud", color: 4 }, true],
  );
  assert.equal(
    presentBot({ ...row, avatarShape: "cloud" }, { chatId: "c1", running: false }).avatar,
    undefined,
  );
});
