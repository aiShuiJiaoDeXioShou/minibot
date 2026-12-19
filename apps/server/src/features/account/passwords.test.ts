import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, verifyPassword } from "./passwords.ts";

test("密码哈希每次不同，都能验证", async () => {
  const a = await hashPassword("correct horse");
  const b = await hashPassword("correct horse");
  assert.notEqual(a, b);
  assert.ok(await verifyPassword("correct horse", a));
  assert.ok(await verifyPassword("correct horse", b));
  assert.equal(await verifyPassword("wrong horse", a), false);
  assert.equal(await verifyPassword("correct horse", "不认识的格式"), false);
});
