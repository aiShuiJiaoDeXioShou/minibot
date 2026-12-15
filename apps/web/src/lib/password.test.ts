import assert from "node:assert/strict";
import { test } from "node:test";
import { newPasswordProblems } from "./password.ts";

test("新密码：太短、太长、两次不一样各有提示，都对时没有问题", () => {
  assert.deepEqual(newPasswordProblems("1234567", "1234567"), { password: "新密码至少 8 个字符" });
  assert.deepEqual(newPasswordProblems("x".repeat(201), "x".repeat(201)), {
    password: "新密码不能超过 200 个字符",
  });
  assert.deepEqual(newPasswordProblems("12345678", "12345679"), { again: "两次输入的不一样" });
  // 首尾的空白也算密码的一部分，和 server 一样不去掉。
  assert.deepEqual(newPasswordProblems(" 1234567", " 1234567"), {});
  assert.deepEqual(newPasswordProblems("12345678", "12345678"), {});
});
