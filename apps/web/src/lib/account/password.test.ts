import assert from "node:assert/strict";
import { test } from "node:test";
import { changePasswordProblems, resetPasswordProblems } from "./password.ts";

test("重置密码：空、太短、太长、两次不一样各有提示，都对时没有问题", () => {
  assert.deepEqual(resetPasswordProblems({ password: "", again: "" }), {
    password: "请填写新密码",
  });
  assert.deepEqual(resetPasswordProblems({ password: "1234567", again: "1234567" }), {
    password: "新密码至少 8 个字符",
  });
  assert.deepEqual(resetPasswordProblems({ password: "x".repeat(201), again: "x".repeat(201) }), {
    password: "新密码不能超过 200 个字符",
  });
  assert.deepEqual(resetPasswordProblems({ password: "12345678", again: "12345679" }), {
    again: "两次输入的不一样",
  });
  // 首尾的空白也算密码的一部分，和 server 一样不去掉。
  assert.deepEqual(resetPasswordProblems({ password: " 1234567", again: " 1234567" }), {});
  assert.deepEqual(resetPasswordProblems({ password: "12345678", again: "12345678" }), {});
});

test("修改密码：现在的密码和新密码各自报，两次不一样只在新密码合格后才报", () => {
  assert.deepEqual(changePasswordProblems({ current: "", password: "", again: "x" }), {
    current: "请填写现在的密码",
    password: "请填写新密码",
  });
  assert.deepEqual(
    changePasswordProblems({ current: "x".repeat(201), password: "12345678", again: "1" }),
    { current: "现在的密码不能超过 200 个字符", again: "两次输入的不一样" },
  );
  assert.deepEqual(
    changePasswordProblems({ current: " ", password: "12345678", again: "12345678" }),
    {},
  );
});
