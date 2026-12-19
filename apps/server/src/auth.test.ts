import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { eq } from "drizzle-orm";
import {
  createSession,
  createUser,
  deleteSession,
  findSession,
  hashPassword,
  hashToken,
  verifyPassword,
} from "./auth.ts";
import { SESSION_COOKIE, SESSION_TTL } from "#core/http/cookie.ts";
import { sessions } from "#core/db/schema/index.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";

test("密码哈希每次不同，都能验证", async () => {
  const a = await hashPassword("correct horse");
  const b = await hashPassword("correct horse");
  assert.notEqual(a, b);
  assert.ok(await verifyPassword("correct horse", a));
  assert.ok(await verifyPassword("correct horse", b));
  assert.equal(await verifyPassword("wrong horse", a), false);
  assert.equal(await verifyPassword("correct horse", "不认识的格式"), false);
});

const cookie = (token: string) => `theme=dark; ${SESSION_COOKIE}=${token}`;

describe("登录会话", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  const expireAt = (token: string, at: number) =>
    t.db
      .update(sessions)
      .set({ expiresAt: new Date(at) })
      .where(eq(sessions.tokenHash, hashToken(token)));

  test("数据库里只有随机串的哈希", async () => {
    const user = await createUser(t.db, {
      name: "小王",
      email: "Wang@Example.com",
      password: "12345678",
    });
    assert.equal(user?.email, "wang@example.com");
    const token = await createSession(t.db, user!.id);
    const rows = await t.db.select().from(sessions);
    assert.deepEqual(
      rows.map((r) => r.tokenHash),
      [hashToken(token)],
    );
    assert.notEqual(rows[0]!.tokenHash, token);
    assert.deepEqual((await findSession(t.db, cookie(token)))?.member, user);
  });

  test("没带 cookie、随机串不对、登出之后都找不到会话", async () => {
    const user = await createUser(t.db, {
      name: "小李",
      email: "li@example.com",
      password: "12345678",
    });
    const token = await createSession(t.db, user!.id);
    assert.equal(await findSession(t.db, undefined), undefined);
    assert.equal(await findSession(t.db, "theme=dark"), undefined);
    assert.equal(await findSession(t.db, cookie("not-a-token")), undefined);
    await deleteSession(t.db, cookie(token));
    assert.equal(await findSession(t.db, cookie(token)), undefined);
  });

  test("过期的会话无效；剩下不到一半时续满", async () => {
    const user = await createUser(t.db, {
      name: "小赵",
      email: "zhao@example.com",
      password: "12345678",
    });
    const token = await createSession(t.db, user!.id);
    assert.equal((await findSession(t.db, cookie(token)))?.renewed, false);

    await expireAt(token, Date.now() + SESSION_TTL / 2 - 60_000);
    assert.equal((await findSession(t.db, cookie(token)))?.renewed, true);
    const [row] = await t.db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)));
    assert.ok(row!.expiresAt.getTime() > Date.now() + SESSION_TTL - 60_000);

    await expireAt(token, Date.now() - 1000);
    assert.equal(await findSession(t.db, cookie(token)), undefined);
    // 下一次有人登录时，过期的会话被删掉。
    await createSession(t.db, user!.id);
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
    assert.ok(await createUser(t.db, account));
    assert.equal(await createUser(t.db, { ...account, email: " DUP@example.com " }), undefined);
  });
});
