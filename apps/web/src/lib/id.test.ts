import assert from "node:assert/strict";
import { test } from "node:test";
import { randomId } from "./id.ts";

test("randomId 生成 v4 的 UUID，每次不同", () => {
  const id = randomId();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(id, randomId());
});
