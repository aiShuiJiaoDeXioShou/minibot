import assert from "node:assert/strict";
import { test } from "node:test";
import { getDraft, setDraft } from "./drafts.ts";

test("对话草稿按对话 id 记住，空字符串清掉", () => {
  assert.equal(getDraft("draft-test-a"), "");
  setDraft("draft-test-a", "写了一半");
  assert.equal(getDraft("draft-test-a"), "写了一半");
  assert.equal(getDraft("draft-test-b"), "");
  setDraft("draft-test-a", "");
  assert.equal(getDraft("draft-test-a"), "");
});
