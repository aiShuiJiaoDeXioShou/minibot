import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type {
  Invite,
  Member,
  PasswordReset,
  ResetStatus,
  SessionState,
} from "@minibot/protocol/api";
import { eq } from "drizzle-orm";
import { hashToken } from "./passwords.ts";
import { RESET_TTL } from "./account.service.ts";
import { passwordResets, sessions } from "#core/db/schema/index.ts";
import { FakeSocket } from "#testing/runner.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { testClient } from "#testing/client.ts";
import { testDeps, type TestDeps } from "#testing/app.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };
const wang = { name: "小王", email: "wang@example.com", password: "battery staple" };

type Client = ReturnType<typeof testClient>;

// 从登录响应的 Set-Cookie 里算出这个登录会话的标识（`findSession` 返回的 `id`），用来假扮它的 `/ws` 连接。
const sessionIdOf = (setCookie: string[]) => hashToken(setCookie[0]!.split(";")[0]!.split("=")[1]!);

// 这一组测试按顺序进行，共用一套依赖：老板建账号，邀请小王注册。
describe("改密码和重置链接的接口", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let deps: TestDeps;
  let api: TestDeps["http"];
  let admin: Client;
  let wangId: string;
  let bossId: string;

  // 用邮箱和密码开一个新的「浏览器」并登录，返回它和这次登录会话的 `/ws` 假连接。
  async function login(account: { email: string; password: string }) {
    const client = testClient(api);
    const res = await client.post<SessionState>("/api/login", account);
    assert.equal(res.status, 200);
    const page = new FakeSocket();
    deps.events.attach(page.asWebSocket(), {
      sessionId: sessionIdOf(res.setCookie),
      member: { id: "x", name: "x", email: account.email },
    });
    return { client, page };
  }

  test("没登录时改密码、生成重置链接都是 401；查和用重置链接不用登录", async () => {
    deps = await testDeps(t.db);
    api = deps.http;
    admin = testClient(api);
    for (const res of [
      await admin.post("/api/password", { current: "a", password: "12345678" }),
      await admin.post("/api/members/x/reset"),
    ])
      assert.deepEqual([res.status, res.body], [401, { error: "请先登录" }]);
    const missing = await admin.get<ResetStatus>("/api/resets/nope");
    assert.equal(missing.status, 200);
    assert.ok(!missing.body.valid && /重置链接不对/.test(missing.body.reason));
    const accept = await admin.post("/api/resets/nope/accept", { password: "new password" });
    assert.equal(accept.status, 410);

    const setup = await admin.post<SessionState>("/api/setup", boss);
    bossId = setup.body.state === "signedIn" ? setup.body.member.id : "";
    const invite = (await admin.post<Invite>("/api/invites")).body;
    const joined = await testClient(api).post<SessionState>(
      `/api/invites/${invite.token}/accept`,
      wang,
    );
    wangId = joined.body.state === "signedIn" ? joined.body.member.id : "";
    assert.ok(wangId);
  });

  test("改密码：现在的密码不对时 400 并说明；新密码太短 400", async () => {
    const wrong = await admin.post("/api/password", { current: "nope", password: "new password" });
    assert.deepEqual([wrong.status, wrong.body], [400, { error: "现在的密码不对，请重新输入" }]);
    const short = await admin.post("/api/password", { current: boss.password, password: "1234" });
    assert.deepEqual([short.status, short.body], [400, { error: "新密码至少 8 个字符" }]);
    const missing = await admin.post("/api/password", { password: "new password" });
    assert.equal(missing.status, 400);
  });

  test("改密码成功：别的登录会话失效、/ws 断开，当前这个保留；别人的不受影响", async () => {
    const other = await login(boss);
    const wangSession = await login(wang);
    const current = await login(boss);
    const res = await current.client.post("/api/password", {
      current: boss.password,
      password: "new horse battery",
    });
    assert.deepEqual([res.status, res.body], [200, { ok: true }]);
    boss.password = "new horse battery";

    assert.equal(other.page.closed?.code, 4401);
    assert.deepEqual((await other.client.get("/api/session")).body, { state: "signedOut" });
    // 最早那个浏览器（admin）也是老板的另一个登录会话。
    assert.deepEqual((await admin.get("/api/session")).body, { state: "signedOut" });
    assert.equal(current.page.closed, undefined);
    assert.equal((await current.client.get<SessionState>("/api/session")).body.state, "signedIn");
    assert.equal(wangSession.page.closed, undefined);
    assert.equal(
      (await wangSession.client.get<SessionState>("/api/session")).body.state,
      "signedIn",
    );

    // 旧密码登不上，新密码可以。
    const old = await testClient(api).post("/api/login", { ...boss, password: "correct horse" });
    assert.equal(old.status, 401);
    admin = current.client;
  });

  test("生成重置链接：给自己 409，没有这个成员 404；24 小时有效，库里只存哈希", async () => {
    const self = await admin.post(`/api/members/${bossId}/reset`);
    assert.equal(self.status, 409);
    assert.equal((await admin.post("/api/members/nope/reset")).status, 404);

    const before = Date.now();
    const res = await admin.post<PasswordReset>(`/api/members/${wangId}/reset`);
    assert.equal(res.status, 200);
    assert.match(res.body.token, /^[\w-]{43}$/);
    assert.ok(
      res.body.expiresAt >= before + RESET_TTL && res.body.expiresAt <= Date.now() + RESET_TTL,
    );
    const [row] = await t.db
      .select()
      .from(passwordResets)
      .where(eq(passwordResets.tokenHash, hashToken(res.body.token)));
    assert.deepEqual([row!.userId, row!.createdBy], [wangId, bossId]);

    const status = await testClient(api).get<ResetStatus>(`/api/resets/${res.body.token}`);
    assert.deepEqual(status.body, {
      valid: true,
      expiresAt: res.body.expiresAt,
      member: { id: wangId, name: wang.name, email: wang.email },
    });
  });

  test("再给同一个人生成一条，之前没用过的作废", async () => {
    const first = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    const second = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    const guest = testClient(api);
    const old = await guest.get<ResetStatus>(`/api/resets/${first.token}`);
    assert.ok(!old.body.valid && /作废/.test(old.body.reason));
    const used = await guest.post(`/api/resets/${first.token}/accept`, { password: "whatever 1" });
    assert.equal(used.status, 410);
    assert.ok((await guest.get<ResetStatus>(`/api/resets/${second.token}`)).body.valid);
  });

  test("用重置链接：设新密码后直接登录，小王原有的会话全部失效；同一条再用 410", async () => {
    const wangOld = await login(wang);
    const { token } = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    const guest = testClient(api);
    const short = await guest.post(`/api/resets/${token}/accept`, { password: "short" });
    assert.equal(short.status, 400);
    const res = await guest.post<SessionState>(`/api/resets/${token}/accept`, {
      password: "wang new password",
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      state: "signedIn",
      member: { id: wangId, name: wang.name, email: wang.email },
    });
    assert.equal((await guest.get<SessionState>("/api/session")).body.state, "signedIn");
    assert.equal(wangOld.page.closed?.code, 4401);
    assert.deepEqual((await wangOld.client.get("/api/session")).body, { state: "signedOut" });
    const remaining = await t.db.select().from(sessions).where(eq(sessions.userId, wangId));
    assert.equal(remaining.length, 1);

    const again = await guest.post(`/api/resets/${token}/accept`, { password: "another one 1" });
    assert.equal(again.status, 410);
    assert.match((again.body as { error: string }).error, /已经用过/);
    const status = await guest.get<ResetStatus>(`/api/resets/${token}`);
    assert.ok(!status.body.valid && /已经用过/.test(status.body.reason));
    wang.password = "wang new password";
    assert.equal((await testClient(api).post("/api/login", wang)).status, 200);
  });

  test("过期的重置链接不能用", async () => {
    const { token } = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    await t.db
      .update(passwordResets)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(passwordResets.tokenHash, hashToken(token)));
    const guest = testClient(api);
    const status = await guest.get<ResetStatus>(`/api/resets/${token}`);
    assert.ok(!status.body.valid && /过期/.test(status.body.reason));
    const res = await guest.post(`/api/resets/${token}/accept`, { password: "expired pass" });
    assert.equal(res.status, 410);
    assert.match((res.body as { error: string }).error, /过期/);
  });

  test("两个请求同时用同一条重置链接，只有一个成功", async () => {
    const { token } = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    const results = await Promise.all(
      ["first password", "second password"].map((password) =>
        testClient(api).post(`/api/resets/${token}/accept`, { password }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).toSorted(), [200, 410]);
    const winner = results[0]!.status === 200 ? "first password" : "second password";
    wang.password = winner;
    assert.equal((await testClient(api).post("/api/login", wang)).status, 200);
  });

  test("小王自己改了密码后，别人给他生成的还没用过的重置链接作废", async () => {
    const { token } = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    const self = await login(wang);
    const res = await self.client.post("/api/password", {
      current: wang.password,
      password: "remembered it",
    });
    assert.equal(res.status, 200);
    const status = await testClient(api).get<ResetStatus>(`/api/resets/${token}`);
    assert.equal(status.body.valid, false);
    const members = (await admin.get<Member[]>("/api/members")).body;
    assert.equal(members.length, 2);
  });
});
