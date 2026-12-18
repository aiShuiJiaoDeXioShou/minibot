import assert from "node:assert/strict";
import { test } from "node:test";
import { REJECT_REASON } from "@minibot/protocol";
import { rejectHint } from "./reject.ts";

test("凭证不能用的几种原因都告诉人删掉哪个文件重新加入", () => {
  for (const reason of [
    REJECT_REASON.credential,
    REJECT_REASON.unknown,
    REJECT_REASON.removed,
    REJECT_REASON.taken,
  ])
    assert.match(rejectHint(reason, "/x/machine.json")!, /删掉这个文件/);
  assert.match(rejectHint(REJECT_REASON.joinKey, "/x/machine.json")!, /MINIBOT_JOIN_KEY/);
  assert.equal(rejectHint("同一台机器有了新的连接", "/x/machine.json"), undefined);
});
