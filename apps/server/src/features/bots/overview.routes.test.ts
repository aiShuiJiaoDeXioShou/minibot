import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Bot, Member, Overview, Routine } from "@minibot/protocol/api";
import { eq } from "drizzle-orm";
import { connections, deliverables, files, routines, skills } from "#core/db/schema/index.ts";
import { joinRunner, type FakeSocket } from "#testing/runner.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { testClient } from "#testing/client.ts";
import { testDeps, type TestDeps } from "#testing/app.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };
const jobs = (ws: FakeSocket) => ws.sent.filter((m) => m.type === "job");

async function until(check: () => boolean | Promise<boolean>, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("等待超时");
    await new Promise((r) => setTimeout(r, 10));
  }
}

// 按顺序进行：主机 m1 上是「主机」Bot，m2 上是「db-01」，另有一个没有机器的「备用」。
describe("看板概况", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let deps: TestDeps;
  let web: ReturnType<typeof testClient>;
  let host: FakeSocket;
  let hostBot: Bot;
  let db01: Bot;
  let spare: Bot;
  let me: Member;
  const get = async () => {
    const res = await web.get<Overview>("/api/overview");
    assert.equal(res.status, 200);
    return res.body.bots;
  };

  test("没登录时 401", async () => {
    deps = await testDeps(t.db);
    web = testClient(deps.http);
    assert.equal((await web.get("/api/overview")).status, 401);
  });

  test("刚建好：每个 Bot 一行，顺序和 GET /bots 相同，都是空闲、数字都是 0", async () => {
    host = await joinRunner(deps.hub);
    await joinRunner(deps.hub, { machineId: "m2", name: "file-server", host: false });
    await deps.persist.settled();
    me = (await web.post<{ member: Member }>("/api/setup", boss)).body.member;
    await web.patch("/api/settings", { defaultModel: "faux/m" });
    [hostBot] = (await web.get<Bot[]>("/api/bots")).body as [Bot];
    db01 = (await web.post<Bot>("/api/bots", { machineId: "m2", name: "db-01", prompt: "" })).body;
    spare = (await web.post<Bot>("/api/bots", { name: "备用", prompt: "" })).body;
    const rows = await get();
    assert.deepEqual(
      rows.map((r) => r.botId),
      (await web.get<Bot[]>("/api/bots")).body.map((b) => b.id),
    );
    for (const row of rows) {
      assert.deepEqual(row.work, []);
      assert.equal(row.lastActiveAt, undefined);
      assert.equal(row.nextRoutineAt, undefined);
      assert.deepEqual(row.counts, { routines: 0, skills: 0, connections: 0, deliverables: 0 });
    }
  });

  test("成员交给它的任务：写明是谁、在哪条对话、哪条回复；最近活动是任务开始的时间", async () => {
    const before = Date.now();
    await web.post(`/api/chats/${hostBot.chatId}/messages`, { text: "看看磁盘" });
    const job = jobs(host).at(-1);
    const row = (await get()).find((r) => r.botId === hostBot.id)!;
    assert.equal(row.work.length, 1);
    const [work] = row.work;
    assert.equal(work!.runId, job.jobId);
    assert.equal(work!.chatId, hostBot.chatId);
    assert.deepEqual(work!.by, { kind: "member", id: me.id });
    assert.ok(work!.messageId);
    assert.ok(row.lastActiveAt! >= before - 1000);
    // 没有机器的 Bot 被唤醒：替它发的提示也算最近活动，但不算在做事。
    await web.post(`/api/chats/${spare.chatId}/messages`, { text: "在吗" });
    const spareRow = (await get()).find((r) => r.botId === spare.id)!;
    assert.deepEqual(spareRow.work, []);
    assert.ok(spareRow.lastActiveAt);
    host.receive({ type: "done", jobId: job.jobId, seq: 1, status: "succeeded" });
    await deps.runs.settled();
    assert.deepEqual((await get()).find((r) => r.botId === hostBot.id)!.work, []);
  });

  test("例行任务触发的：写明是哪条例行任务；下次触发时间取启用中的最近一次", async () => {
    const soon = new Date(Date.now() + 3600_000);
    const later = new Date(Date.now() + 7200_000);
    const [first] = await t.db
      .insert(routines)
      .values([
        {
          botId: hostBot.id,
          name: "每日巡检",
          instruction: "巡检",
          cron: "0 9 * * *",
          channelId: hostBot.chatId,
          nextAt: later,
        },
        {
          botId: hostBot.id,
          name: "停用的",
          instruction: "x",
          cron: "0 8 * * *",
          channelId: hostBot.chatId,
          nextAt: soon,
          enabled: false,
        },
      ])
      .returning();
    const res = await web.post(`/api/routines/${first!.id}/trigger`);
    assert.equal(res.status, 200);
    await until(() => jobs(host).length >= 2);
    const row = (await get()).find((r) => r.botId === hostBot.id)!;
    assert.deepEqual(row.work[0]!.by, { kind: "routine", id: first!.id, name: "每日巡检" });
    assert.equal(row.nextRoutineAt, later.getTime());
    assert.equal(row.counts.routines, 2);
    const list = (await web.get<Routine[]>(`/api/bots/${hostBot.id}/routines`)).body;
    assert.equal(list.length, 2);
    host.receive({ type: "done", jobId: jobs(host).at(-1).jobId, seq: 1, status: "succeeded" });
    await deps.runs.settled();
    await t.db.delete(routines).where(eq(routines.botId, hostBot.id));
  });

  test("技能和连接数它能用的：团队共享的加它自己的；成果只数它自己的", async () => {
    await t.db.insert(skills).values([
      { name: "team-a", description: "d" },
      { name: "own-a", description: "d", ownerBotId: db01.id },
    ]);
    await t.db.insert(connections).values([
      { name: "gh", transport: "http", url: "http://x" },
      { name: "gh2", transport: "http", url: "http://y", ownerBotId: hostBot.id },
      { name: "gh3", transport: "http", url: "http://z", ownerBotId: hostBot.id },
    ]);
    const [file] = await t.db
      .insert(files)
      .values({ name: "r.md", mime: "text/markdown", size: 3 })
      .returning();
    await t.db.insert(deliverables).values({ fileId: file!.id, botId: db01.id });
    const rows = await get();
    const of = (id: string) => rows.find((r) => r.botId === id)!.counts;
    assert.deepEqual(of(hostBot.id), { routines: 0, skills: 1, connections: 3, deliverables: 0 });
    assert.deepEqual(of(db01.id), { routines: 0, skills: 2, connections: 1, deliverables: 1 });
    assert.deepEqual(of(spare.id), { routines: 0, skills: 1, connections: 1, deliverables: 0 });
  });

  test("Bot 被删后不再出现", async () => {
    await web.delete(`/api/bots/${spare.id}`);
    assert.ok(!(await get()).some((r) => r.botId === spare.id));
  });
});
