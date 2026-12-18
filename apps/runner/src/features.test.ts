import assert from "node:assert/strict";
import { test } from "node:test";
import type { Job } from "@minibot/protocol";
import { type FeatureContext, jobTools, prepare, promptSections } from "./features.ts";

const job: Job = {
  type: "job",
  jobId: "j1",
  sessionId: "s1",
  token: "t",
  bot: { id: "b1", name: "主机", prompt: "" },
  model: { provider: "p", id: "m", contextWindow: 1000 },
  teamMemory: "",
  botMemory: "",
  skills: [],
  mcpTools: [],
  attachments: [],
  prompt: "hi",
};

test("每次任务的工具：四个基本工具在前，之后是各功能登记的；routine 经 call 交给 server", async () => {
  const sent: unknown[] = [];
  const ctx: FeatureContext = {
    job,
    serverUrl: "http://s",
    call: async (tool, args) => {
      sent.push([tool, args]);
      return { content: "两条" };
    },
  };
  const tools = jobTools(ctx);
  assert.deepEqual(
    tools.map((t) => t.name),
    ["bash", "read", "write", "edit", "routine", "team_memory"],
  );
  assert.equal(await tools[4]!.execute({ action: "list" }), "两条");
  assert.equal(await tools[5]!.execute({ action: "read" }), "两条");
  assert.deepEqual(sent, [
    ["routine", { action: "list" }],
    ["team_memory", { action: "read" }],
  ]);
  assert.match(promptSections(ctx).join("\n"), /团队记忆和你的记忆/);
  assert.deepEqual(await prepare(ctx), { text: "", images: [] });
});
