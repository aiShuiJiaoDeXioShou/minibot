import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bot } from "@minibot/protocol/api";
import { botPatch, nameProblem, nameTaken } from "./form.ts";

test("nameTaken 不区分大小写，不算首尾空白", () => {
  const taken = new Set(["Backup", "db-01"]);
  assert.equal(nameTaken(taken, "backup"), true);
  assert.equal(nameTaken(taken, " DB-01 "), true);
  assert.equal(nameTaken(taken, "web-01"), false);
  assert.equal(nameTaken([], ""), false);
});

test("nameProblem 按 PRD N-3 检查名称，原因是 server 的原文，最后才看重名", () => {
  const taken = ["主机"];
  assert.equal(nameProblem(taken, "备份助手"), undefined);
  assert.equal(nameProblem(taken, "  "), "请填写名称");
  assert.equal(nameProblem(taken, "x".repeat(40)), undefined);
  assert.equal(nameProblem(taken, "x".repeat(41)), "名称不能超过 40 个字符");
  assert.equal(nameProblem(taken, "ops@web"), "名称要写在一行里，不能有 @");
  assert.equal(nameProblem(taken, "两\n行"), "名称要写在一行里，不能有 @");
  assert.equal(nameProblem(taken, " 主机 "), "已经有一个叫「主机」的 Bot 了，换一个名称");
  assert.equal(nameProblem(["@主机"], "@主机"), "名称要写在一行里，不能有 @");
});

test("botPatch 只带改了的字段，模型改回默认时发 null", () => {
  const bot: Bot = {
    id: "b1",
    name: "备份助手",
    machineId: "fs",
    prompt: "负责备份",
    model: "deepseek/deepseek-v4-flash",
    thinking: "off",
    chatId: "c1",
    memory: "",
    running: false,
  };
  const same = { name: bot.name, prompt: bot.prompt, model: bot.model, thinking: bot.thinking };
  assert.deepEqual(botPatch(bot, same), {});
  assert.deepEqual(botPatch(bot, { ...same, name: "备份" }), { name: "备份" });
  assert.deepEqual(botPatch(bot, { ...same, prompt: "" }), { prompt: "" });
  assert.deepEqual(botPatch(bot, { ...same, model: undefined }), { model: null });
  assert.deepEqual(botPatch(bot, { ...same, thinking: "high" }), { thinking: "high" });
  assert.deepEqual(botPatch({ ...bot, model: undefined }, { ...same, model: "openai/gpt-5" }), {
    model: "openai/gpt-5",
  });
});
