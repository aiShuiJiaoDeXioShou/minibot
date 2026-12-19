/**
 * 账号（登录状态、邀请、成员、密码和重置链接）的契约测试：只经 HTTP 接口和 `/ws` 的事件断言现在的行为，
 * 补的是 `session.routes.test.ts`、`invites.routes.test.ts`、`members.routes.test.ts`、`password.routes.test.ts` 没有逐字断言的报错原文和事件。
 * 重构之后这些用例不通过，就是对外的行为变了。
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Invite, Member, PasswordReset, SessionState } from "@minibot/protocol/api";
import { and, isNull } from "drizzle-orm";
import { invites, passwordResets } from "#core/db/schema/index.ts";
import { testDeps, type TestDeps } from "#testing/app.ts";
import { testClient } from "#testing/client.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { FakeSocket } from "#testing/runner.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };
const wang = { name: "小王", email: "wang@example.com", password: "battery staple" };

type Client = ReturnType<typeof testClient>;

// 登录响应里 Set-Cookie 的那一对 `名字=值`，交给 `/ws` 的握手鉴权用。
const cookieOf = (setCookie: string[]) => setCookie[0]!.split(";")[0]!;

// 断言状态码和响应体（出错时是 `{ error: 原文 }`）。
const expect = (res: { status: number; body: unknown }, status: number, body: unknown) =>
  assert.deepEqual([res.status, res.body], [status, body]);

// 这一组测试按顺序进行，共用一套 server：老板建账号，邀请小王注册。
describe("账号的契约", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let deps: TestDeps;
  let admin: Client;
  let bossId: string;
  let wangId: string;

  // 像 `/ws` 握手那样按 cookie 认出登录会话，接上一条假的网页连接。
  async function openPage(cookie: string): Promise<FakeSocket> {
    const client = await deps.authenticate(cookie);
    assert.ok(client, "cookie 对应的登录会话不存在");
    const page = new FakeSocket();
    deps.events.attach(page.asWebSocket(), client);
    return page;
  }

  // 用邮箱和密码开一个新的「浏览器」并登录。
  async function login(account: { email: string; password: string }) {
    const client = testClient(deps.http);
    const res = await client.post<SessionState>("/api/login", account);
    assert.equal(res.status, 200);
    return { client, cookie: cookieOf(res.setCookie) };
  }

  test("准备：老板建账号，邀请小王注册", async () => {
    deps = await testDeps(t.db);
    admin = testClient(deps.http);
    const setup = await admin.post<SessionState>("/api/setup", boss);
    assert.equal(setup.status, 200);
    assert.ok(setup.body.state === "signedIn");
    bossId = setup.body.member.id;
    const invite = (await admin.post<Invite>("/api/invites")).body;
    const joined = await testClient(deps.http).post<SessionState>(
      `/api/invites/${invite.token}/accept`,
      wang,
    );
    assert.ok(joined.body.state === "signedIn");
    wangId = joined.body.member.id;
    assert.deepEqual(
      (await admin.get<Member[]>("/api/members")).body.map((m) => m.id),
      [bossId, wangId],
    );
  });

  test("POST /login：字段缺了或不是对象时 400，原文写明缺什么", async () => {
    const web = testClient(deps.http);
    expect(await web.post("/api/login", "不是对象"), 400, {
      error: "请求体必须是一个 JSON 对象",
    });
    expect(await web.post("/api/login", { password: boss.password }), 400, {
      error: "请填写邮箱",
    });
    expect(await web.post("/api/login", { email: boss.email }), 400, { error: "请填写密码" });
    expect(await web.post("/api/login", { email: boss.email, password: "" }), 400, {
      error: "请填写密码",
    });
    expect(await web.post("/api/login", { email: boss.email, password: "x".repeat(201) }), 400, {
      error: "密码不能超过 200 个字符",
    });
  });

  test("POST /logout：只断开这个登录会话的 /ws（4401「已经登出」），同一个人别的登录会话不受影响", async () => {
    const first = await login(wang);
    const second = await login(wang);
    const firstPage = await openPage(first.cookie);
    const secondPage = await openPage(second.cookie);
    expect(await first.client.post("/api/logout"), 200, { ok: true });
    assert.deepEqual(firstPage.closed, { code: 4401, reason: "已经登出" });
    assert.equal(secondPage.closed, undefined);
    assert.deepEqual((await first.client.get("/api/session")).body, { state: "signedOut" });
    assert.equal((await second.client.get<SessionState>("/api/session")).body.state, "signedIn");
    // 登出之后的 cookie 认不出登录会话，`/ws` 握手会被拒绝。
    assert.equal(await deps.authenticate(first.cookie), undefined);
  });

  test("GET /invites/:token：不对、用过、过期各有原文", async () => {
    const guest = testClient(deps.http);
    expect(await guest.get("/api/invites/not-a-token"), 200, {
      valid: false,
      reason: "邀请链接不对，请向发给你的人确认",
    });

    const used = (await admin.post<Invite>("/api/invites")).body;
    const li = { name: "小李", email: "li@example.com", password: "li password" };
    assert.equal(
      (await testClient(deps.http).post(`/api/invites/${used.token}/accept`, li)).status,
      200,
    );
    expect(await guest.get(`/api/invites/${used.token}`), 200, {
      valid: false,
      reason: "这条邀请已经用过了，请让团队里的人重新生成一条",
    });

    const late = (await admin.post<Invite>("/api/invites")).body;
    expect(await guest.get(`/api/invites/${late.token}`), 200, {
      valid: true,
      expiresAt: late.expiresAt,
    });
    await t.db
      .update(invites)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(isNull(invites.usedAt));
    expect(await guest.get(`/api/invites/${late.token}`), 200, {
      valid: false,
      reason: "这条邀请已经过期，请让团队里的人重新生成一条",
    });
  });

  test("POST /invites/:token/accept：先校验请求体再看邀请；不能用时 410，原文就是查询时的原因", async () => {
    const guest = testClient(deps.http);
    // 请求体不对时先报请求体，不看邀请是否还能用。
    expect(
      await guest.post("/api/invites/not-a-token/accept", { ...wang, password: "short" }),
      400,
      { error: "密码至少 8 个字符" },
    );
    expect(await guest.post("/api/invites/not-a-token/accept", { ...wang, name: "" }), 400, {
      error: "请填写名称",
    });
    expect(
      await guest.post("/api/invites/not-a-token/accept", { ...wang, email: "zhao@example.com" }),
      410,
      { error: "邀请链接不对，请向发给你的人确认" },
    );

    const fresh = (await admin.post<Invite>("/api/invites")).body;
    const zhao = { name: "小赵", email: "zhao@example.com", password: "zhao password" };
    assert.equal(
      (await testClient(deps.http).post(`/api/invites/${fresh.token}/accept`, zhao)).status,
      200,
    );
    expect(
      await guest.post(`/api/invites/${fresh.token}/accept`, {
        ...zhao,
        email: "qian@example.com",
      }),
      410,
      { error: "这条邀请已经用过了，请让团队里的人重新生成一条" },
    );

    const stale = (await admin.post<Invite>("/api/invites")).body;
    await t.db
      .update(invites)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(isNull(invites.usedAt));
    expect(
      await guest.post(`/api/invites/${stale.token}/accept`, { ...zhao, email: "sun@example.com" }),
      410,
      { error: "这条邀请已经过期，请让团队里的人重新生成一条" },
    );
    assert.deepEqual((await guest.get("/api/session")).body, { state: "signedOut" });
  });

  test("POST /password：按「现在的密码」「新密码」的顺序校验，原文写明是哪一项", async () => {
    const me = await login(wang);
    expect(await me.client.post("/api/password", {}), 400, { error: "请填写现在的密码" });
    expect(await me.client.post("/api/password", { current: wang.password }), 400, {
      error: "请填写新密码",
    });
    expect(
      await me.client.post("/api/password", {
        current: wang.password,
        password: "x".repeat(201),
      }),
      400,
      { error: "新密码不能超过 200 个字符" },
    );
    // 两项都不对时先报格式，不去比对现在的密码。
    expect(await me.client.post("/api/password", { current: "wrong", password: "short" }), 400, {
      error: "新密码至少 8 个字符",
    });
    expect(await me.client.post("/api/password", "x"), 400, {
      error: "请求体必须是一个 JSON 对象",
    });
  });

  test("DELETE /members/:id、POST /members/:id/reset：自己 409、不存在 404，原文逐字", async () => {
    expect(await admin.delete("/api/members/nope"), 404, { error: "没有这个成员" });
    expect(await admin.post(`/api/members/${bossId}/reset`), 409, {
      error: "不能给自己生成重置链接，改自己的密码请用「修改密码」",
    });
    expect(await admin.post("/api/members/nope/reset"), 404, { error: "没有这个成员" });
  });

  test("GET /resets/:token：不对、用过、作废、过期各有原文；能用时带着是给谁的", async () => {
    const guest = testClient(deps.http);
    expect(await guest.get("/api/resets/not-a-token"), 200, {
      valid: false,
      reason: "重置链接不对，请向发给你的人确认",
    });

    const revoked = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    const used = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    expect(await guest.get(`/api/resets/${revoked.token}`), 200, {
      valid: false,
      reason:
        "这条重置链接已经作废：之后又生成过新的，或者密码已经改过了。还需要的话，请用最新的那一条或让同事重新生成",
    });
    expect(await guest.get(`/api/resets/${used.token}`), 200, {
      valid: true,
      expiresAt: used.expiresAt,
      member: { id: wangId, name: wang.name, email: wang.email },
    });
    wang.password = "wang reset password";
    const redeemed = await testClient(deps.http).post<SessionState>(
      `/api/resets/${used.token}/accept`,
      { password: wang.password },
    );
    expect(redeemed, 200, {
      state: "signedIn",
      member: { id: wangId, name: wang.name, email: wang.email },
    });
    expect(await guest.get(`/api/resets/${used.token}`), 200, {
      valid: false,
      reason: "这条重置链接已经用过了。忘了新密码的话，请让同事重新生成一条",
    });

    const late = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    await t.db
      .update(passwordResets)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(and(isNull(passwordResets.usedAt), isNull(passwordResets.revokedAt)));
    expect(await guest.get(`/api/resets/${late.token}`), 200, {
      valid: false,
      reason: "这条重置链接已经过期，请让同事重新生成一条",
    });
  });

  test("POST /resets/:token/accept：先校验新密码；链接不能用时 410，原文就是查询时的原因", async () => {
    const guest = testClient(deps.http);
    expect(await guest.post("/api/resets/not-a-token/accept", {}), 400, {
      error: "请填写新密码",
    });
    expect(await guest.post("/api/resets/not-a-token/accept", { password: "short" }), 400, {
      error: "新密码至少 8 个字符",
    });
    expect(await guest.post("/api/resets/not-a-token/accept", { password: "long enough" }), 410, {
      error: "重置链接不对，请向发给你的人确认",
    });

    const first = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    const second = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    expect(
      await guest.post(`/api/resets/${first.token}/accept`, { password: "long enough" }),
      410,
      {
        error:
          "这条重置链接已经作废：之后又生成过新的，或者密码已经改过了。还需要的话，请用最新的那一条或让同事重新生成",
      },
    );
    wang.password = "wang second password";
    assert.equal(
      (await testClient(deps.http).post(`/api/resets/${second.token}/accept`, wang)).status,
      200,
    );
    expect(
      await guest.post(`/api/resets/${second.token}/accept`, { password: "long enough" }),
      410,
      {
        error: "这条重置链接已经用过了。忘了新密码的话，请让同事重新生成一条",
      },
    );

    const late = (await admin.post<PasswordReset>(`/api/members/${wangId}/reset`)).body;
    await t.db
      .update(passwordResets)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(and(isNull(passwordResets.usedAt), isNull(passwordResets.revokedAt)));
    expect(await guest.post(`/api/resets/${late.token}/accept`, { password: "long enough" }), 410, {
      error: "这条重置链接已经过期，请让同事重新生成一条",
    });
    // 没用成的那几次都没有改掉小王的密码。
    assert.equal((await testClient(deps.http).post("/api/login", wang)).status, 200);
  });
});
