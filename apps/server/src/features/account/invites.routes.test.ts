import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Invite, InviteStatus, Member, SessionState } from "@minibot/protocol/api";
import { eq } from "drizzle-orm";
import { hashToken } from "./passwords.ts";
import { invites, users } from "#core/db/schema/index.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { testClient } from "#testing/client.ts";
import { testDeps } from "#testing/app.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };
const wang = { name: "小王", email: "wang@example.com", password: "battery staple" };
const DAY = 24 * 3600_000;

describe("邀请和成员的接口", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  // 已经登录的老板，第一个测试里创建。
  let admin: ReturnType<typeof testClient>;
  const invite = async () => (await admin.post<Invite>("/api/invites")).body;

  test("没登录不能生成邀请；登录后生成的邀请 7 天有效，数据库里只有哈希", async () => {
    const api = (await testDeps(t.db)).http;
    admin = testClient(api);
    assert.equal((await admin.post("/api/invites")).status, 401);
    await admin.post("/api/setup", boss);

    const before = Date.now();
    const res = await admin.post<Invite>("/api/invites");
    assert.equal(res.status, 200);
    assert.match(res.body.token, /^[\w-]{43}$/);
    assert.ok(res.body.expiresAt >= before + 7 * DAY && res.body.expiresAt <= Date.now() + 7 * DAY);
    const [row] = await t.db.select().from(invites);
    assert.equal(row!.tokenHash, hashToken(res.body.token));
    const [creator] = await t.db.select().from(users);
    assert.equal(row!.createdBy, creator!.id);
  });

  test("没登录也能查邀请是否有效", async () => {
    const guest = testClient((await testDeps(t.db)).http);
    const { token, expiresAt } = await invite();
    assert.deepEqual((await guest.get("/api/invites/" + token)).body, { valid: true, expiresAt });
    const wrong = await guest.get<InviteStatus>("/api/invites/not-a-token");
    assert.equal(wrong.status, 200);
    assert.ok(!wrong.body.valid && /邀请链接不对/.test(wrong.body.reason));
  });

  test("用邀请注册后就是已登录，出现在成员列表里；邀请只能用一次", async () => {
    const deps = await testDeps(t.db);
    const published: unknown[] = [];
    deps.events.publish = (event) => void published.push(event);
    const api = deps.http;
    const guest = testClient(api);
    const { token } = await invite();
    const res = await guest.post<SessionState>(`/api/invites/${token}/accept`, wang);
    assert.equal(res.status, 200);
    // 在线的网页收到通知，重新取成员列表。
    assert.deepEqual(published, [{ type: "changed", resource: "members" }]);
    assert.ok(res.body.state === "signedIn" && res.body.member.email === wang.email);
    assert.deepEqual((await guest.get("/api/session")).body, res.body);

    const members = await guest.get<Member[]>("/api/members");
    assert.deepEqual(
      members.body.map((m) => [m.name, m.email]),
      [
        [boss.name, boss.email],
        [wang.name, wang.email],
      ],
    );
    assert.deepEqual(Object.keys(members.body[0]!).toSorted(), ["email", "id", "name"]);

    const status = await guest.get<InviteStatus>("/api/invites/" + token);
    assert.ok(!status.body.valid && /已经用过了/.test(status.body.reason));
    const again = await testClient(api).post(`/api/invites/${token}/accept`, {
      ...wang,
      email: "li@example.com",
    });
    assert.equal(again.status, 410);
    const [row] = await t.db
      .select()
      .from(invites)
      .where(eq(invites.tokenHash, hashToken(token)));
    assert.equal(row!.usedBy, res.body.member.id);
    // 新成员也能登出再用密码登录。
    await guest.post("/api/logout");
    assert.equal(
      (await guest.post("/api/login", { email: wang.email, password: wang.password })).status,
      200,
    );
  });

  test("过期的、不存在的邀请不能注册", async () => {
    const guest = testClient((await testDeps(t.db)).http);
    const { token } = await invite();
    await t.db
      .update(invites)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invites.tokenHash, hashToken(token)));
    const status = await guest.get<InviteStatus>("/api/invites/" + token);
    assert.ok(!status.body.valid && /已经过期/.test(status.body.reason));
    const expired = await guest.post<{ error: string }>(`/api/invites/${token}/accept`, {
      ...wang,
      email: "late@example.com",
    });
    assert.equal(expired.status, 410);
    assert.match(expired.body.error, /已经过期/);
    assert.equal((await guest.post("/api/invites/not-a-token/accept", wang)).status, 410);
    assert.deepEqual((await guest.get("/api/session")).body, { state: "signedOut" });
  });

  test("邮箱已经注册过、内容不对时不占用邀请", async () => {
    const guest = testClient((await testDeps(t.db)).http);
    const { token } = await invite();
    const taken = await guest.post(`/api/invites/${token}/accept`, {
      ...wang,
      email: "BOSS@example.com",
    });
    assert.deepEqual(
      [taken.status, taken.body],
      [409, { error: "这个邮箱已经注册过了，请直接登录" }],
    );
    const bad = await guest.post(`/api/invites/${token}/accept`, { ...wang, password: "short" });
    assert.equal(bad.status, 400);
    assert.deepEqual((await guest.get<InviteStatus>("/api/invites/" + token)).body.valid, true);
    assert.equal(
      (await guest.post(`/api/invites/${token}/accept`, { ...wang, email: "zhao@example.com" }))
        .status,
      200,
    );
  });

  test("两个人同时用同一条邀请，只有一个注册成功", async () => {
    const api = (await testDeps(t.db)).http;
    const { token } = await invite();
    const count = async () => (await t.db.select().from(users)).length;
    const before = await count();
    const results = await Promise.all(
      ["x", "y", "z"].map((who) =>
        testClient(api).post(`/api/invites/${token}/accept`, {
          ...wang,
          email: `${who}@example.com`,
        }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).toSorted(), [200, 410, 410]);
    assert.equal(await count(), before + 1);
  });
});
