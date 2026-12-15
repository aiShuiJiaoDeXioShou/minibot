import assert from "node:assert/strict";
import { test } from "node:test";
import type { Provider } from "@minibot/protocol/api";
import { filterProviders, modelAvailable, sortProviders } from "./providers.ts";

const provider = (
  id: string,
  name: string,
  connected = false,
  models: string[] = [],
): Provider => ({
  id,
  name,
  connected,
  auth: ["apiKey"],
  models,
});

const list = [
  provider("anthropic", "Anthropic"),
  provider("opencode-go", "OpenCode Go", true, ["opencode-go/glm-5.4"]),
  provider("openai", "OpenAI"),
  provider("deepseek", "DeepSeek", true, ["deepseek/deepseek-flash"]),
];

test("sortProviders 把已接入的排在前面，其余顺序不变", () => {
  assert.deepEqual(
    sortProviders(list).map((p) => p.id),
    ["opencode-go", "deepseek", "anthropic", "openai"],
  );
});

test("filterProviders 按名称或 id 筛选，不区分大小写，忽略空格", () => {
  assert.deepEqual(
    filterProviders(list, "opencode go").map((p) => p.id),
    ["opencode-go"],
  );
  assert.deepEqual(
    filterProviders(list, "OPEN").map((p) => p.id),
    ["opencode-go", "openai"],
  );
  assert.deepEqual(
    filterProviders(list, "deepseek").map((p) => p.id),
    ["deepseek"],
  );
  assert.equal(filterProviders(list, "  ").length, 4);
  assert.equal(filterProviders(list, "bedrock").length, 0);
});

test("modelAvailable 只认已接入的 provider 列出的模型", () => {
  assert.equal(modelAvailable(list, "opencode-go/glm-5.4"), true);
  assert.equal(modelAvailable(list, "opencode-go/nope"), false);
  const loggedOut = list.map((p) => (p.id === "deepseek" ? { ...p, connected: false } : p));
  assert.equal(modelAvailable(loggedOut, "deepseek/deepseek-flash"), false);
});
