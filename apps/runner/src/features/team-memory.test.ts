import assert from "node:assert/strict";
import { test } from "node:test";
import { type TeamMemoryArgs, parseRunnerMessage } from "@minibot/protocol";
import { teamMemoryTool } from "./team-memory.ts";

// 记下工具交给 `call` 的参数，并确认它能通过 server 入口处的校验。
function setup() {
  const seen: TeamMemoryArgs[] = [];
  const tool = teamMemoryTool(async (args) => {
    const msg = { type: "call", jobId: "j1", callId: "c1", tool: "team_memory", args };
    assert.ok(parseRunnerMessage(JSON.stringify(msg)), JSON.stringify(args));
    seen.push(args);
    return "好了";
  });
  return { seen, tool };
}

test("三个动作整理成协议里的结构，多余的字段去掉；replace 的 new 可以是空的", async () => {
  const { seen, tool } = setup();
  assert.equal(await tool.execute({ action: "read", text: "多余" }), "好了");
  await tool.execute({ action: "append", text: "- 改配置前先备份" });
  await tool.execute({ action: "replace", old: "备份", new: "备份原文件" });
  await tool.execute({ action: "replace", old: "- 改配置前先备份", new: "" });
  assert.deepEqual(seen, [
    { action: "read" },
    { action: "append", text: "- 改配置前先备份" },
    { action: "replace", old: "备份", new: "备份原文件" },
    { action: "replace", old: "- 改配置前先备份", new: "" },
  ]);
});

test("缺字段、动作不认识时直接报错，不发给 server", async () => {
  const { seen, tool } = setup();
  await assert.rejects(tool.execute({ action: "append", text: "  " }), /append 需要 text/);
  await assert.rejects(tool.execute({ action: "replace", new: "x" }), /replace 需要 old/);
  await assert.rejects(
    tool.execute({ action: "replace", old: " \n", new: "x" }),
    /replace 需要 old/,
  );
  await assert.rejects(tool.execute({ action: "replace", old: "x" }), /replace 需要 new/);
  await assert.rejects(tool.execute({ action: "write" }), /action 只能是/);
  assert.deepEqual(seen, []);
});
