import assert from "node:assert/strict";
import { test } from "node:test";
import { MCP_TOOL_NAME_MAX, mcpToolName } from "./mcp.ts";

test("mcpToolName 只留允许的字符，太长时截短并带上哈希", () => {
  assert.equal(mcpToolName("github", "search_code", "x"), "mcp__github__search_code");
  assert.equal(mcpToolName("我的 库", "a.b", "x"), "mcp________a_b");
  const long = mcpToolName("c".repeat(40), "t".repeat(40), "0123456789abcdef");
  assert.equal(long.length, MCP_TOOL_NAME_MAX);
  assert.ok(long.endsWith("_01234567"));
  assert.match(long, /^[A-Za-z0-9_-]+$/);
});
