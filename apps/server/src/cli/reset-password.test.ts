import assert from "node:assert/strict";
import { before, describe, mock, test } from "node:test";
import type { AccountService } from "#features/account/account.service.ts";
import { testDeps } from "#testing/app.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { runResetPassword } from "./reset-password.ts";

// 跑一次命令，收下它打印的内容。
async function run(args: string[], env: NodeJS.ProcessEnv) {
  const out: string[] = [];
  const err: string[] = [];
  const log = mock.method(console, "log", (...parts: unknown[]) => void out.push(parts.join(" ")));
  const error = mock.method(
    console,
    "error",
    (...parts: unknown[]) => void err.push(parts.join(" ")),
  );
  try {
    const code = await runResetPassword(args, env);
    return { code, out: out.join("\n"), err: err.join("\n") };
  } finally {
    log.mock.restore();
    error.mock.restore();
  }
}

test("reset-password：没写邮箱时打印用法并失败，--help 成功", async () => {
  const none = await run([], {});
  assert.equal(none.code, 1);
  assert.match(none.err, /minibot reset-password <邮箱>/);
  const help = await run(["--help"], {});
  assert.equal(help.code, 0);
  assert.match(help.out, /minibot reset-password <邮箱>/);
});

test("reset-password：没有 DATABASE_URL 时说明怎么设", async () => {
  const res = await run(["a@b.c"], {});
  assert.equal(res.code, 1);
  assert.match(res.err, /没有设置 DATABASE_URL/);
});

describe("reset-password 命令", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let account: AccountService;
  before(async () => {
    account = (await testDeps(t.db)).account;
  });

  test("还没有任何账号、邮箱不存在时失败并说明", async () => {
    const empty = await run(["boss@example.com"], { DATABASE_URL: t.url });
    assert.equal(empty.code, 1);
    assert.match(empty.err, /现在还没有任何账号/);
    await account.createMember({
      name: "老板",
      email: "Boss@Example.com",
      password: "correct horse",
    });
    const wrong = await run(["nobody@example.com"], { DATABASE_URL: t.url });
    assert.equal(wrong.code, 1);
    assert.match(wrong.err, /没有邮箱是 nobody@example.com 的成员/);
    assert.match(wrong.err, /boss@example.com/);
  });

  test("打印能用的重置链接：设了 MINIBOT_URL 用它，没设用 localhost 加 PORT 并提示替换", async () => {
    const configured = await run([" BOSS@example.com "], {
      DATABASE_URL: t.url,
      MINIBOT_URL: "https://bot.example.com/",
    });
    assert.equal(configured.code, 0);
    const token = /https:\/\/bot\.example\.com\/reset\/([\w-]{43})/.exec(configured.out)?.[1];
    assert.ok(token, configured.out);
    assert.doesNotMatch(configured.out, /没有设置 MINIBOT_URL/);
    const status = await account.resetStatus(token);
    assert.ok(status.valid && status.member.email === "boss@example.com");

    const local = await run(["boss@example.com"], { DATABASE_URL: t.url, PORT: "3995" });
    assert.equal(local.code, 0);
    assert.match(local.out, /http:\/\/localhost:3995\/reset\/[\w-]{43}/);
    assert.match(local.out, /没有设置 MINIBOT_URL/);
    // 新的一条让上一条作废。
    assert.equal((await account.resetStatus(token)).valid, false);
  });
});
