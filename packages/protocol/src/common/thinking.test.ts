import assert from "node:assert/strict";
import { test } from "node:test";
import { isThinking } from "./thinking.ts";

test("isThinking 只认关、低、中、高四档", () => {
  for (const level of ["off", "low", "medium", "high"]) assert.equal(isThinking(level), true);
  for (const bad of ["minimal", "xhigh", "max", "High", "", undefined, null, 1])
    assert.equal(isThinking(bad), false);
});
