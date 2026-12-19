import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { modelNames } from "./connections.presenter.ts";

describe("名称、设置、值的展开", () => {
  test("交给模型的名字：重名时加哈希", () => {
    const names = modelNames([
      { connection: "a.b", tool: "x" },
      { connection: "a_b", tool: "x" },
      { connection: "gh", tool: "search" },
    ]);
    assert.equal(names[0], "mcp__a_b__x");
    assert.match(names[1]!, /^mcp__a_b__x_[0-9a-f]{8}$/);
    assert.equal(names[2], "mcp__gh__search");
  });
});
