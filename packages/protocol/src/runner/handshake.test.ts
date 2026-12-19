import assert from "node:assert/strict";
import { test } from "node:test";
import { REJECT_REASON } from "./handshake.ts";

test("拒绝的原因放得进 WebSocket 的关闭帧（最多 123 个字节）", () => {
  for (const reason of Object.values(REJECT_REASON))
    assert.ok(Buffer.byteLength(reason) <= 123, reason);
});
