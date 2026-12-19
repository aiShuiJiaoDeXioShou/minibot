/**
 * 例行任务的契约测试：只经 HTTP 接口、webhook（`/hook/:token`）、`/ws` 的事件和假 runner 的 `call`/`result` 断言现在的行为。
 * `routines.routes.test.ts`、`routines.service.test.ts` 已经覆盖了接口的主要流程和触发；那里的 `routine` 工具多用正则比对，
 * 这里补的是交给模型的内容和报错的原文（逐字）、几个没测到的报错（一次性的时间已过不能启用、webhook 停用和太大时的原文），
 * 以及失败时不发事件。时钟固定在上海时间 2026-12-15（周二）09:30，定时器不会到点。
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { RoutineArgs } from "@minibot/protocol";
import type { Bot, Routine, ServerEvent, SessionState } from "@minibot/protocol/api";
import { testDeps, type TestDeps } from "#testing/app.ts";
import { testClient } from "#testing/client.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { FakeSocket, joinRunner } from "#testing/runner.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };
const T0 = Date.parse("2026-12-15T01:30:00Z");
const CRON_HINT =
  "5 段依次是 分(0-59) 时(0-23) 日(1-31) 月(1-12) 周(0-6，0 是周日)，例如每个工作日 9 点是 `0 9 * * 1-5`";

type Result = { type: "result"; callId: string; ok: boolean; content?: string; error?: string };
type Clock = NonNullable<NonNullable<Parameters<typeof testDeps>[1]>["clock"]>;

async function until(check: () => boolean | Promise<boolean>, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("等的事情一直没有发生");
    await new Promise((r) => setTimeout(r, 5));
  }
}

const idIn = (content: string) => /id：(\S+)/.exec(content)![1]!;

// 这一组测试按顺序进行，共用一套 server：主机 m1 上的「主机」Bot 在自己的对话里有一次执行中的任务，routine 都经它调用。
describe("例行任务的契约", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let now = T0;
  // 定时器从不到点：这里只测接口和工具，触发经「立即触发」和 webhook。
  const clock: Clock = { now: () => now, setTimer: () => () => {} };
  let deps: TestDeps;
  let web: ReturnType<typeof testClient>;
  let host: FakeSocket;
  let hostBot: Bot;
  let jobId: string;
  let page: FakeSocket;
  let callSeq = 0;
  let dailyId: string;

  // 等 `wait` 毫秒还没有 result 时返回 `undefined`（被丢掉的 call 不会有 result）。
  async function call(args: unknown, wait = 5000): Promise<Result | undefined> {
    const callId = `r${++callSeq}`;
    host.receive({ type: "call", jobId, callId, tool: "routine", args });
    const found = () =>
      host.sent.find((m) => m.type === "result" && m.callId === callId) as Result | undefined;
    await until(() => found() !== undefined, wait).catch(() => {});
    return found();
  }
  async function ok(args: RoutineArgs): Promise<string> {
    const result = await call(args);
    assert.equal(result?.ok, true, result?.error);
    return result!.content!;
  }
  async function fails(args: RoutineArgs, error: string) {
    const result = await call(args);
    assert.deepEqual(result, { type: "result", callId: result?.callId, ok: false, error });
  }
  const routineEvents = () =>
    (page.sent as ServerEvent[]).filter((e) => e.type === "changed" && e.resource === "routines");
  const list = async () => (await web.get<Routine[]>(`/api/bots/${hostBot.id}/routines`)).body;
  const hook = (token: string, init?: RequestInit) => deps.http.request(`/hook/${token}`, init);

  test("准备：主机连上，团队默认时区是上海，主机 Bot 有一次执行中的任务", async () => {
    deps = await testDeps(t.db, { clock });
    web = testClient(deps.http);
    host = await joinRunner(deps.hub);
    const setup = await web.post<SessionState>("/api/setup", boss);
    const who = await deps.authenticate(setup.setCookie[0]!.split(";")[0]!);
    page = new FakeSocket();
    deps.events.attach(page.asWebSocket(), who!);
    await web.patch("/api/settings", { defaultModel: "faux/m", timezone: "Asia/Shanghai" });
    await until(async () => (await web.get<Bot[]>("/api/bots")).body.length === 1);
    [hostBot] = (await web.get<Bot[]>("/api/bots")).body as [Bot];
    await web.post(`/api/chats/${hostBot.chatId}/messages`, { text: "帮我建例行任务" });
    jobId = host.sent.filter((m) => m.type === "job").at(-1).jobId;
  });

  test("list：名下没有时写明没有", async () => {
    assert.equal(await ok({ action: "list" }), "你名下还没有例行任务。");
  });

  test("create：交给模型的内容逐字；发一次 changed: routines", async () => {
    page.sent.length = 0;
    const content = await ok({
      action: "create",
      name: " 每日巡检 ",
      instruction: " 查磁盘 ",
      schedule: { cron: "0  9 * *  1-5" },
      webhook: false,
    });
    dailyId = idIn(content);
    assert.equal(
      content,
      [
        "已创建例行任务：",
        `- id：${dailyId}`,
        "  名称：每日巡检",
        "  状态：启用",
        "  定时：cron `0 9 * * 1-5`（工作日 09:00），时区 Asia/Shanghai，团队默认时区",
        "  webhook：没有",
        "  下次触发：2026-12-16 09:00（周三）（Asia/Shanghai）",
        "  发到：你自己的对话",
        "  指令：查磁盘",
        "",
        "把下次触发时间告诉成员。",
      ].join("\n"),
    );
    assert.deepEqual(routineEvents(), [
      { type: "changed", resource: "routines", botId: hostBot.id },
    ]);
  });

  test("create：只有 webhook 的；链接用网页访问 server 的地址", async () => {
    const content = await ok({
      action: "create",
      name: "告警",
      instruction: "排查",
      webhook: true,
    });
    const id = idIn(content);
    const [routine] = (await list()).filter((r) => r.id === id);
    assert.match(routine!.webhook!, /^http:\/\/localhost\/hook\/[\w-]{32}$/);
    assert.equal(
      content,
      [
        "已创建例行任务：",
        `- id：${id}`,
        "  名称：告警",
        "  状态：启用",
        "  定时：没有",
        `  webhook：${routine!.webhook}（GET 或 POST 都会触发一次）`,
        "  下次触发：无（只由 webhook 触发）",
        "  发到：你自己的对话",
        "  指令：排查",
        "",
        "把 webhook 链接告诉成员。",
      ].join("\n"),
    );
  });

  test("create：定时和 webhook 都有时两样都告诉成员，webhook 和前面的中文之间有空格", async () => {
    const content = await ok({
      action: "create",
      name: "夜间备份",
      instruction: "备份",
      schedule: { cron: "0 2 * * *" },
      webhook: true,
    });
    assert.ok(content.endsWith("\n\n把下次触发时间和 webhook 链接告诉成员。"), content);
    // 后面的测试按名下有两条来断言，这条删掉。
    await ok({ action: "delete", id: idIn(content) });
  });

  test("create：名称、指令、cron、at、时区、重名不对时的原文逐字，不建、不发事件", async () => {
    page.sent.length = 0;
    const base = { action: "create", instruction: "x", webhook: false } as const;
    const daily = { cron: "0 9 * * *" };
    await fails({ ...base, name: "长".repeat(61), schedule: daily }, "name 不能超过 60 个字符");
    await fails({ ...base, name: "两\n行", schedule: daily }, "name 要写在一行里");
    await fails(
      { ...base, name: "长指令", instruction: "x".repeat(20_001), schedule: daily },
      "instruction 不能超过 20000 个字符",
    );
    await fails(
      { ...base, name: "a", schedule: { cron: "0 0 9 * * *" } },
      `cron「0 0 9 * * *」有 6 段，要写 5 段。${CRON_HINT}`,
    );
    await fails(
      { ...base, name: "a", schedule: { cron: "0 0 30 2 *" } },
      "cron「0 0 30 2 *」永远不会触发（例如 2 月 30 日），换一个",
    );
    const invalid = await call({ ...base, name: "a", schedule: { cron: "0 25 * * *" } });
    assert.equal(invalid?.ok, false);
    assert.ok(invalid!.error!.startsWith("cron「0 25 * * *」不合法（"), invalid!.error);
    assert.ok(invalid!.error!.endsWith(`）。${CRON_HINT}`), invalid!.error);
    await fails(
      { ...base, name: "a", schedule: { at: "下周一" } },
      "at「下周一」不是一个时间。写成 2027-01-05T09:00:00 这样（按 timezone 或团队默认时区解释），或者带上偏移，如 2027-01-05T09:00:00+08:00",
    );
    await fails(
      { ...base, name: "a", schedule: { at: "2027-02-30T09:00" } },
      "at「2027-02-30T09:00」里的日期或时间不存在",
    );
    await fails(
      { ...base, name: "a", schedule: { at: "2026-12-15T09:00" } },
      "at「2026-12-15T09:00」已经过去了：现在是 2026-12-15 09:30（周二）（Asia/Shanghai）。要写一个以后的时间；不确定现在的日期时先用 bash 执行 date",
    );
    await fails(
      { ...base, name: "a", schedule: { cron: "* * * * *", timezone: "Mars/Base" } },
      "时区「Mars/Base」不存在。要写 IANA 时区名，例如 Asia/Shanghai；成员没有特别说明时不要写 timezone，会用团队默认时区（现在是 Asia/Shanghai）",
    );
    await fails(
      { ...base, name: "每日巡检", schedule: daily },
      `你名下已经有一条叫「每日巡检」的例行任务（id ${dailyId}）。要改它就用 update；要另建一条就换一个名称`,
    );
    assert.deepEqual(routineEvents(), []);
    assert.equal((await list()).length, 2);
  });

  test("参数不合 schema 的 call（既没有 schedule 也没有 webhook）被丢掉，没有 result", async () => {
    const dropped = await call(
      { action: "create", name: "b", instruction: "x", webhook: false },
      200,
    );
    assert.equal(dropped, undefined);
    assert.equal((await list()).length, 2);
  });

  test("list：每条带上次触发和累计次数，内容逐字", async () => {
    const content = await ok({ action: "list" });
    const lines = content.split("\n");
    assert.equal(lines[0], "你名下有 2 条例行任务：");
    assert.deepEqual(lines.slice(1, 11), [
      `- id：${dailyId}`,
      "  名称：每日巡检",
      "  状态：启用",
      "  定时：cron `0 9 * * 1-5`（工作日 09:00），时区 Asia/Shanghai，团队默认时区",
      "  webhook：没有",
      "  下次触发：2026-12-16 09:00（周三）（Asia/Shanghai）",
      "  发到：你自己的对话",
      "  上次触发：还没有触发过",
      "  累计触发：0 次",
      "  指令：查磁盘",
    ]);
  });

  test("update：写明这次改了什么；什么都没改时也写明；不存在的 id 和改完没有触发方式的原文逐字", async () => {
    page.sent.length = 0;
    const renamed = await ok({ action: "update", id: dailyId, name: "工作日巡检" });
    assert.ok(renamed.startsWith("已修改例行任务。这次改了：名称。现在是：\n"), renamed);
    assert.match(renamed, /\n {2}名称：工作日巡检\n/);
    assert.deepEqual(routineEvents(), [
      { type: "changed", resource: "routines", botId: hostBot.id },
    ]);

    page.sent.length = 0;
    const same = await ok({ action: "update", id: dailyId });
    assert.ok(same.startsWith("已修改例行任务。没有需要改的地方。现在是：\n"), same);
    assert.deepEqual(routineEvents(), []);

    await fails(
      { action: "update", id: "nope", name: "x" },
      "你名下没有 id 为「nope」的例行任务。先用 list 查看你名下的例行任务和它们的 id",
    );
    await fails(
      { action: "update", id: dailyId, schedule: null },
      "改完之后就没有任何触发方式了，没有修改。要保留 webhook 就不要写 webhook: false；要保留定时就不要写 removeSchedule；要停掉这条例行任务就用 delete",
    );
    const both = await ok({
      action: "update",
      id: dailyId,
      instruction: "查磁盘和内存",
      schedule: { at: "2026-12-20T10:00" },
      webhook: true,
    });
    assert.ok(
      both.startsWith("已修改例行任务。这次改了：指令、定时、开了 webhook。现在是：\n"),
      both,
    );
    assert.match(
      both,
      /定时：一次性，2026-12-20 10:00（周日）（Asia\/Shanghai，团队默认时区），触发后自动删除/,
    );
  });

  test("delete：没有 webhook 的结果逐字；不存在的 id 原文逐字", async () => {
    const temp = idIn(
      await ok({
        action: "create",
        name: "临时",
        instruction: "x",
        schedule: { cron: "0 3 * * *" },
        webhook: false,
      }),
    );
    page.sent.length = 0;
    assert.equal(
      await ok({ action: "delete", id: temp }),
      `已删除例行任务「临时」（id ${temp}）。`,
    );
    assert.deepEqual(routineEvents(), [
      { type: "changed", resource: "routines", botId: hostBot.id },
    ]);
    await fails(
      { action: "delete", id: temp },
      `你名下没有 id 为「${temp}」的例行任务。先用 list 查看你名下的例行任务和它们的 id`,
    );
  });

  test("PATCH /routines/:id：请求体不是对象 400；状态没变时不发事件", async () => {
    const bad = await web.patch(`/api/routines/${dailyId}`, [true]);
    assert.deepEqual([bad.status, bad.body], [400, { error: "请求体必须是一个 JSON 对象" }]);
    page.sent.length = 0;
    const same = await web.patch<Routine>(`/api/routines/${dailyId}`, { enabled: true });
    assert.equal(same.status, 200);
    assert.equal(same.body.enabled, true);
    assert.deepEqual(routineEvents(), []);
  });

  test("PATCH /routines/:id：一次性的、时间已过、没有 webhook 的不能启用（409），原文逐字", async () => {
    const once = idIn(
      await ok({
        action: "create",
        name: "一次性",
        instruction: "x",
        schedule: { at: "2026-12-15T12:00" },
        webhook: false,
      }),
    );
    assert.equal((await web.patch(`/api/routines/${once}`, { enabled: false })).status, 200);
    now = Date.parse("2026-12-15T05:00:00Z");
    page.sent.length = 0;
    const res = await web.patch(`/api/routines/${once}`, { enabled: true });
    assert.deepEqual(
      [res.status, res.body],
      [
        409,
        {
          error:
            "这条一次性的例行任务时间已经过了，启用了也不会再触发。可以立即触发一次，或者删除它",
        },
      ],
    );
    assert.deepEqual(routineEvents(), []);
    assert.equal((await list()).find((r) => r.id === once)!.enabled, false);
    // 已经过时的一次性例行任务还能在网页上立即触发。
    assert.equal((await web.post(`/api/routines/${once}/trigger`)).status, 200);
    now = T0;
  });

  test("webhook：停用时 409、正文太大 413，原文逐字；不触发", async () => {
    const alert = (await list()).find((r) => r.name === "告警")!;
    const token = alert.webhook!.split("/hook/")[1]!;
    const big = await hook(token, { method: "POST", body: "x".repeat(256 * 1024 + 1) });
    assert.deepEqual([big.status, await big.json()], [413, { error: "请求的正文不能超过 256 KB" }]);
    await web.patch(`/api/routines/${alert.id}`, { enabled: false });
    const disabled = await hook(token, { method: "POST", body: "x" });
    assert.deepEqual(
      [disabled.status, await disabled.json()],
      [409, { error: "这条例行任务已经停用，这次调用没有触发" }],
    );
    assert.equal((await list()).find((r) => r.id === alert.id)!.count, 0);
    await web.patch(`/api/routines/${alert.id}`, { enabled: true });
    const fired = await hook(token);
    assert.equal(fired.status, 202);
    const body = (await fired.json()) as { fireId: string };
    assert.deepEqual(Object.keys(body), ["fireId"]);
    assert.equal((await list()).find((r) => r.id === alert.id)!.count, 1);
  });

  test("webhook：先认随机串再查正文大小，随机串不对时正文再大也是 404，原文逐字；HEAD 不认随机串，都是 405", async () => {
    for (const body of ["x", "x".repeat(256 * 1024 + 1)]) {
      const wrong = await hook("nope", { method: "POST", body });
      assert.deepEqual([wrong.status, await wrong.json()], [404, { error: "没有这个 webhook" }]);
    }
    assert.equal((await hook("nope", { method: "HEAD" })).status, 405);
  });
});
