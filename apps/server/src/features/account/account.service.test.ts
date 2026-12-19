import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { SESSION_COOKIE, SESSION_TTL } from "#core/http/cookie.ts";
import { sessions } from "#core/db/schema/index.ts";
import { testDeps } from "#testing/app.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import type { AccountService } from "./account.service.ts";
import { hashToken } from "./passwords.ts";

const cookie = (token: string) => `theme=dark; ${SESSION_COOKIE}=${token}`;

describe("登录会话", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let service: AccountService;
  before(async () => {
    service = (await testDeps(t.db)).account;
  });
  const expireAt = (token: string, at: number) =>
    t.db
      .update(sessions)
      .set({ expiresAt: new Date(at) })
      .where(eq(sessions.tokenHash, hashToken(token)));

  test("数据库里只有随机串的哈希", async () => {
    const user = await service.createMember({
      name: "小王",
      email: "Wang@Example.com",
      password: "12345678",
    });
    assert.equal(user?.email, "wang@example.com");
    const token = await service.openSession(user!.id);
    const rows = await t.db.select().from(sessions);
    assert.deepEqual(
      rows.map((r) => r.tokenHash),
      [hashToken(token)],
    );
    assert.notEqual(rows[0]!.tokenHash, token);
    assert.deepEqual((await service.findSession(cookie(token)))?.member, user);
  });

  test("没带 cookie、随机串不对、登出之后都找不到会话", async () => {
    const user = await service.createMember({
      name: "小李",
      email: "li@example.com",
      password: "12345678",
    });
    const token = await service.openSession(user!.id);
    assert.equal(await service.findSession(undefined), undefined);
    assert.equal(await service.findSession("theme=dark"), undefined);
    assert.equal(await service.findSession(cookie("not-a-token")), undefined);
    await service.logout(cookie(token), undefined);
    assert.equal(await service.findSession(cookie(token)), undefined);
  });

  test("过期的会话无效；剩下不到一半时续满", async () => {
    const user = await service.createMember({
      name: "小赵",
      email: "zhao@example.com",
      password: "12345678",
    });
    const token = await service.openSession(user!.id);
    assert.equal((await service.findSession(cookie(token)))?.renewed, false);

    await expireAt(token, Date.now() + SESSION_TTL / 2 - 60_000);
    assert.equal((await service.findSession(cookie(token)))?.renewed, true);
    const [row] = await t.db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)));
    assert.ok(row!.expiresAt.getTime() > Date.now() + SESSION_TTL - 60_000);

    await expireAt(token, Date.now() - 1000);
    assert.equal(await service.findSession(cookie(token)), undefined);
    // 下一次有人登录时，过期的会话被删掉。
    await service.openSession(user!.id);
    assert.deepEqual(
      await t.db
        .select()
        .from(sessions)
        .where(eq(sessions.tokenHash, hashToken(token))),
      [],
    );
  });

  test("邮箱重复时不建账号", async () => {
    const account = { name: "老赵", email: "dup@example.com", password: "12345678" };
    assert.ok(await service.createMember(account));
    assert.equal(await service.createMember({ ...account, email: " DUP@example.com " }), undefined);
  });
});
