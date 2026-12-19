import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SessionState } from "@minibot/protocol/api";
import { SESSION_COOKIE } from "#core/http/cookie.ts";
import { sessions, users } from "#core/db/schema/index.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { testClient } from "#testing/client.ts";
import { testDeps } from "#testing/app.ts";
import { createEvents } from "#core/ws/events.ts";
import { createApi } from "../app.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };

// 这一组测试按顺序走一遍首次访问：前面的测试建的账号，后面的接着用。
describe("登录状态的接口", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();

  test("还没有账号时是 setup，要登录的接口返回 401", async () => {
    const web = testClient((await testDeps(t.db)).http);
    assert.deepEqual(await web.get("/api/session"), {
      status: 200,
      body: { state: "setup" },
      setCookie: [],
    });
    const members = await web.get("/api/members");
    assert.deepEqual([members.status, members.body], [401, { error: "请先登录" }]);
    const unknown = await web.get("/api/no-such-thing");
    assert.equal(unknown.status, 401);
  });

  test("创建第一个账号时校验请求体", async () => {
    const web = testClient((await testDeps(t.db)).http);
    const cases: [unknown, string][] = [
      [undefined, "请求体必须是一个 JSON 对象"],
      [[boss], "请求体必须是一个 JSON 对象"],
      [{ ...boss, name: "  " }, "请填写名称"],
      [{ ...boss, name: "长".repeat(41) }, "名称不能超过 40 个字符"],
      [{ ...boss, email: 42 }, "请填写邮箱"],
      [{ ...boss, email: "不是邮箱" }, "邮箱的格式不对"],
      [{ ...boss, password: "short" }, "密码至少 8 个字符"],
    ];
    for (const [body, error] of cases) {
      const res = await web.post("/api/setup", body);
      assert.deepEqual([res.status, res.body], [400, { error }]);
    }
    assert.deepEqual(await t.db.select().from(users), []);
  });

  test("创建第一个账号后就是已登录；cookie 是 HttpOnly、SameSite=Lax", async () => {
    const web = testClient((await testDeps(t.db)).http);
    const res = await web.post<SessionState>("/api/setup", {
      ...boss,
      email: " Boss@Example.com ",
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.state === "signedIn");
    assert.deepEqual(
      { name: res.body.member.name, email: res.body.member.email },
      { name: "老板", email: "boss@example.com" },
    );
    assert.equal(res.setCookie.length, 1);
    const cookie = res.setCookie[0]!;
    assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=[\\w-]{43};`));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Max-Age=2592000/);
    assert.match(cookie, /Path=\//);
    assert.doesNotMatch(cookie, /Secure/);

    assert.deepEqual((await web.get("/api/session")).body, res.body);
    const stored = await t.db.select().from(users);
    assert.equal(stored.length, 1);
    assert.match(stored[0]!.passwordHash, /^scrypt:/);
    assert.ok(!stored[0]!.passwordHash.includes(boss.password));
  });

  test("已经有账号时不能再创建第一个账号", async () => {
    const web = testClient((await testDeps(t.db)).http);
    assert.deepEqual((await web.get("/api/session")).body, { state: "signedOut" });
    const res = await web.post("/api/setup", { ...boss, email: "other@example.com" });
    assert.deepEqual([res.status, res.body], [409, { error: "已经有账号了，请直接登录" }]);
    assert.equal((await t.db.select().from(users)).length, 1);
  });

  test("密码错、邮箱没注册都是 401，提示相同", async () => {
    const web = testClient((await testDeps(t.db)).http);
    const wrong = await web.post("/api/login", { email: boss.email, password: "wrong horse" });
    const nobody = await web.post("/api/login", {
      email: "nobody@example.com",
      password: boss.password,
    });
    assert.deepEqual([wrong.status, wrong.body], [401, { error: "邮箱或密码不对" }]);
    assert.deepEqual([nobody.status, nobody.body], [wrong.status, wrong.body]);
    assert.deepEqual(wrong.setCookie, []);
    assert.equal((await web.post("/api/login", { email: boss.email })).status, 400);
    assert.deepEqual((await web.get("/api/session")).body, { state: "signedOut" });
  });

  test("登录、登出：登出后原来的 cookie 作废", async () => {
    const api = (await testDeps(t.db)).http;
    const web = testClient(api);
    const login = await web.post<SessionState>("/api/login", {
      email: "BOSS@example.com",
      password: boss.password,
    });
    assert.equal(login.status, 200);
    assert.equal(login.body.state, "signedIn");
    assert.equal((await web.get("/api/members")).status, 200);
    const cookie = login.setCookie[0]!.split(";")[0]!;

    const logout = await web.post("/api/logout");
    assert.deepEqual([logout.status, logout.body], [200, { ok: true }]);
    assert.match(logout.setCookie[0]!, new RegExp(`^${SESSION_COOKIE}=;.*Max-Age=0`));
    assert.deepEqual((await web.get("/api/session")).body, { state: "signedOut" });
    // 即使有人留着登出前的 cookie，也用不了。
    const replay = await api.request("/api/members", { headers: { cookie } });
    assert.equal(replay.status, 401);
    assert.equal((await web.post("/api/logout")).status, 200);
  });

  test("会话快到期时，用到它的请求把 cookie 也续上", async () => {
    const web = testClient((await testDeps(t.db)).http);
    await web.post("/api/login", { email: boss.email, password: boss.password });
    assert.deepEqual((await web.get("/api/session")).setCookie, []);
    await t.db.update(sessions).set({ expiresAt: new Date(Date.now() + 24 * 3600_000) });
    const renewed = await web.get("/api/members");
    assert.equal(renewed.status, 200);
    assert.match(
      renewed.setCookie[0]!,
      new RegExp(`^${SESSION_COOKIE}=[\\w-]{43};.*Max-Age=2592000`),
    );
  });

  test("经 HTTPS 的反向代理访问时 cookie 带 Secure", async () => {
    const res = await (
      await testDeps(t.db)
    ).http.request("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-proto": "https" },
      body: JSON.stringify({ email: boss.email, password: boss.password }),
    });
    assert.match(res.headers.getSetCookie()[0]!, /Secure/);
  });

  test("两个人同时创建第一个账号，只有一个成功", async () => {
    await t.db.delete(sessions);
    await t.db.delete(users);
    const api = (await testDeps(t.db)).http;
    const results = await Promise.all(
      ["a", "b", "c", "d"].map((who) =>
        testClient(api).post("/api/setup", { ...boss, email: `${who}@example.com` }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).toSorted(), [200, 409, 409, 409]);
    assert.equal((await t.db.select().from(users)).length, 1);
  });

  test("登录之后，没有的接口返回 404；程序出错返回 500，不带内部信息", async () => {
    const web = testClient((await testDeps(t.db)).http);
    const [first] = await t.db.select().from(users);
    await web.post("/api/login", { email: first!.email, password: boss.password });
    const missing = await web.get("/api/no-such-thing");
    assert.deepEqual([missing.status, missing.body], [404, { error: "没有这个接口" }]);

    // 拿一个不能用的数据库句柄来制造程序错误。`events` 是真的：模型接入的接口在创建时就要往它上面登记处理函数。
    const broken = testClient(createApi({ events: createEvents() } as never));
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args) => logged.push(...args);
    try {
      const boom = await broken.get("/api/session");
      assert.deepEqual(
        [boom.status, boom.body],
        [500, { error: "server 出错了，请看 server 的日志" }],
      );
    } finally {
      console.error = original;
    }
    assert.equal(logged.length, 1);
  });
});
