import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Usage } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import { createModels, findJobModel, streamHandler } from "./llm.ts";

async function setup() {
  const models = await createModels(mkdtempSync(join(tmpdir(), "minibot-llm-")));
  const faux = fauxProvider({ provider: "faux", models: [{ id: "m" }] });
  models.registerNativeProvider(faux.provider);
  const usages: Usage[] = [];
  const handle = streamHandler(models, (token) =>
    token === "ok" ? { session: "s1", onUsage: (u) => usages.push(u) } : undefined,
  );
  return { models, faux, usages, handle };
}

function request(token: string, body: unknown) {
  return new Request("http://x/api/stream", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function readEvents(res: Response) {
  const text = await res.text();
  return text
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)));
}

test("转发去掉 partial，工具调用带 id 和名称，结束时记用量", async () => {
  const { faux, usages, handle } = await setup();
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall("bash", { command: "df" }, { id: "t1" })]),
  ]);
  const res = await handle(
    request("ok", { model: { provider: "faux", id: "m" }, context: { messages: [] } }),
  );
  assert.equal(res.status, 200);
  const events = await readEvents(res);
  assert.equal(events[0].type, "start");
  assert.ok(events.every((e) => !("partial" in e)));
  const start = events.find((e) => e.type === "toolcall_start");
  assert.deepEqual([start.id, start.toolName], ["t1", "bash"]);
  const end = events.find((e) => e.type === "toolcall_end");
  assert.deepEqual(end.toolCall.arguments, { command: "df" });
  assert.equal(events.at(-1).type, "done");
  assert.equal(usages.length, 1);
});

test("令牌无效返回 401，模型不存在返回 400", async () => {
  const { handle } = await setup();
  const body = { model: { provider: "faux", id: "m" }, context: { messages: [] } };
  assert.equal((await handle(request("bad", body))).status, 401);
  const missing = { ...body, model: { provider: "faux", id: "nope" } };
  assert.equal((await handle(request("ok", missing))).status, 400);
  assert.equal((await handle(request("ok", { model: {} }))).status, 400);
});

test("findJobModel 去掉 headers", async () => {
  const { models } = await setup();
  const model = findJobModel(models, "faux/m");
  assert.equal(model?.id, "m");
  assert.ok(!("headers" in (model ?? {})));
  assert.equal(findJobModel(models, "faux/nope"), undefined);
});
