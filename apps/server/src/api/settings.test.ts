import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Chat, Settings, TeamMemory } from "@minibot/protocol/api";
import { eq } from "drizzle-orm";
import { channels, messages, settings, users } from "../schema.ts";
import { createJoinKey } from "../join-key.ts";
import { parseTimezone } from "../settings.ts";
import {
  connectRunner,
  FakeSocket,
  skipWithoutDatabase,
  TEST_JOIN_KEY,
  testClient,
  testDeps,
  useTestDatabase,
} from "../testing.ts";
import { type ApiDeps, resolveServerUrl } from "./http.ts";
import { createApi } from "./index.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };

const from = (headers: Record<string, string>, configured?: string) =>
  resolveServerUrl(configured, (name) => headers[name]);

test("server 的地址：设了 MINIBOT_URL 就用它，否则按请求头推断", () => {
  assert.equal(from({ host: "192.168.1.10:3000" }), "http://192.168.1.10:3000");
  assert.equal(
    from({ host: "127.0.0.1:3000", "x-forwarded-proto": "https", "x-forwarded-host": "bot.x.com" }),
    "https://bot.x.com",
  );
  // 经过多层代理时取第一个值；只带了 proto 的代理仍然用 Host。
  assert.equal(
    from({ host: "a", "x-forwarded-proto": "https, http", "x-forwarded-host": "bot.x.com, lb" }),
    "https://bot.x.com",
  );
  assert.equal(from({ host: "bot.x.com", "x-forwarded-proto": "https" }), "https://bot.x.com");
  assert.equal(from({ host: "bot.x.com", "x-forwarded-proto": "ftp" }), "http://bot.x.com");
  assert.equal(from({}), "http://localhost");
  assert.equal(
    from(
      { host: "127.0.0.1:3000", "x-forwarded-host": "bot.x.com" },
      "https://minibot.example.com",
    ),
    "https://minibot.example.com",
  );
});

test("时区名：只认 IANA 时区名，返回规范写法", () => {
  assert.equal(parseTimezone("Asia/Shanghai"), "Asia/Shanghai");
  assert.equal(parseTimezone("asia/shanghai"), "Asia/Shanghai");
  assert.equal(parseTimezone("America/Port-au-Prince"), "America/Port-au-Prince");
  assert.equal(parseTimezone("Etc/GMT+8"), "Etc/GMT+8");
  assert.equal(parseTimezone("UTC"), "UTC");
  for (const bad of ["", "+08:00", "Mars/Phobos", "北京时间", "Asia/Shanghai ", "GMT+8", "../x"])
    assert.equal(parseTimezone(bad), undefined, bad);
});

// 这一组测试按顺序进行，共用一套依赖。
describe("对话、团队记忆、设置的接口", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let deps: ApiDeps;
  let web: ReturnType<typeof testClient>;
  const events: unknown[] = [];

  test("没登录都是 401", async () => {
    deps = await testDeps(t.db);
    const page = new FakeSocket();
    deps.events.attach(page.asWebSocket(), { sessionId: "s", member: { ...boss, id: "u" } });
    page.send = (text) => void events.push(JSON.parse(text));
    web = testClient(createApi(deps));
    for (const res of [
      await web.get("/api/chats"),
      await web.post("/api/chats", { name: "巡检" }),
      await web.get("/api/memory"),
      await web.put("/api/memory", { text: "x" }),
      await web.get("/api/settings"),
      await web.patch("/api/settings", { timezone: "UTC" }),
    ])
      assert.deepEqual([res.status, res.body], [401, { error: "请先登录" }]);
    connectRunner(deps.hub);
    await deps.persist.settled();
    await web.post("/api/setup", boss);
  });

  test("对话列表：每个 Bot 自己的对话加全部群聊，带最后一条消息的时间", async () => {
    const [own] = (await web.get<Chat[]>("/api/chats")).body;
    assert.ok(own?.kind === "bot");
    assert.deepEqual(Object.keys(own).toSorted(), ["botId", "id", "kind"]);

    events.length = 0;
    const created = await web.post<Chat>("/api/chats", { name: " 巡检 " });
    assert.equal(created.status, 200);
    assert.deepEqual(created.body, { id: created.body.id, kind: "group", name: "巡检" });
    assert.deepEqual(events, [{ type: "changed", resource: "chats" }]);
    const [row] = await t.db.select().from(channels).where(eq(channels.id, created.body.id));
    const [member] = await t.db.select().from(users);
    assert.equal(row!.createdBy, member!.id);
    // 群聊可以重名。
    const twin = await web.post<Chat>("/api/chats", { name: "巡检" });
    assert.equal(twin.status, 200);

    const say = (channelId: string, at: number) =>
      t.db.insert(messages).values({
        channelId,
        authorKind: "member",
        authorId: member!.id,
        parts: [{ kind: "text", text: "在吗" }],
        createdAt: new Date(at),
      });
    await say(created.body.id, 1000);
    await say(created.body.id, 3000);
    await say(created.body.id, 2000);
    await say(own.id, 5000);
    assert.deepEqual((await web.get<Chat[]>("/api/chats")).body, [
      { ...own, lastMessageAt: 5000 },
      { ...created.body, lastMessageAt: 3000 },
      twin.body,
    ]);
  });

  test("建群聊时校验名称", async () => {
    const cases: [unknown, string][] = [
      [[], "请求体必须是一个 JSON 对象"],
      [{}, "请填写名称"],
      [{ name: " " }, "请填写名称"],
      [{ name: "长".repeat(41) }, "名称不能超过 40 个字符"],
    ];
    for (const [body, error] of cases) {
      const res = await web.post("/api/chats", body);
      assert.deepEqual([res.status, res.body], [400, { error }]);
    }
  });

  test("团队记忆：读、整份覆盖，内容原样保存，可以清空", async () => {
    assert.deepEqual((await web.get("/api/memory")).body, { text: "" });
    const text = "\n# 约定\n\n- 巡检每天 9 点\n";
    events.length = 0;
    const saved = await web.put<TeamMemory>("/api/memory", { text });
    assert.deepEqual([saved.status, saved.body], [200, { text }]);
    assert.deepEqual(events, [{ type: "changed", resource: "memory" }]);
    assert.deepEqual((await web.get("/api/memory")).body, { text });
    assert.equal((await t.db.select().from(settings))[0]!.teamMemory, text);

    for (const [body, error] of [
      [{}, "请填写团队记忆"],
      [{ text: 42 }, "请填写团队记忆"],
      [{ text: "长".repeat(1_000_001) }, "团队记忆不能超过 1000000 个字符"],
    ] as const) {
      const res = await web.put("/api/memory", body);
      assert.deepEqual([res.status, res.body], [400, { error }]);
    }
    assert.deepEqual((await web.get("/api/memory")).body, { text });
    assert.deepEqual((await web.put("/api/memory", { text: "" })).body, { text: "" });
  });

  test("读设置：加入密钥、按请求推断的 server 地址；还没选默认模型时没有这个字段", async () => {
    const res = await web.get<Settings>("/api/settings");
    assert.equal(res.status, 200);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    assert.deepEqual(res.body, {
      timezone: zone,
      joinKey: TEST_JOIN_KEY,
      serverUrl: "http://localhost",
    });

    // 设了 MINIBOT_URL、环境变量盖过了加入密钥时，返回的是实际生效的值。
    const configured = testClient(
      createApi({
        ...deps,
        serverUrl: "https://bot.example.com",
        joinKey: createJoinKey(t.db, { stored: TEST_JOIN_KEY, env: "from-env" }),
      }),
    );
    await configured.post("/api/login", boss);
    const fixed = (await configured.get<Settings>("/api/settings")).body;
    assert.deepEqual([fixed.serverUrl, fixed.joinKey], ["https://bot.example.com", "from-env"]);
  });

  test("改默认模型和默认时区：只改写了的字段，成功后发 changed", async () => {
    events.length = 0;
    const model = await web.patch<Settings>("/api/settings", { defaultModel: "faux/m" });
    assert.equal(model.status, 200);
    assert.equal(model.body.defaultModel, "faux/m");
    const zone = await web.patch<Settings>("/api/settings", { timezone: "america/new_york" });
    assert.deepEqual([zone.body.defaultModel, zone.body.timezone], ["faux/m", "America/New_York"]);
    assert.deepEqual(events, [
      { type: "changed", resource: "settings" },
      { type: "changed", resource: "settings" },
    ]);
    const both = await web.patch<Settings>("/api/settings", {
      defaultModel: "faux/m2",
      timezone: "Asia/Shanghai",
      joinKey: "不能改",
      serverUrl: "不能改",
    });
    assert.deepEqual(both.body, {
      defaultModel: "faux/m2",
      timezone: "Asia/Shanghai",
      joinKey: TEST_JOIN_KEY,
      serverUrl: "http://localhost",
    });
    assert.deepEqual((await web.get("/api/settings")).body, both.body);

    events.length = 0;
    assert.deepEqual((await web.patch("/api/settings", {})).body, both.body);
    assert.deepEqual(events, []);
  });

  test("模型不是 server 上有的、时区不是合法的 IANA 时区名时 400，什么都不改", async () => {
    const before = (await web.get("/api/settings")).body;
    const cases: [Record<string, unknown>, string][] = [
      [{ defaultModel: "faux/没有这个" }, "server 上没有模型 faux/没有这个"],
      [{ defaultModel: "deepseek" }, "模型要写成 provider/id 的形式"],
      [{ defaultModel: null }, "模型要写成 provider/id 的形式"],
      [{ timezone: "+08:00" }, "时区要写 IANA 时区名，例如 Asia/Shanghai"],
      [{ timezone: "Mars/Phobos" }, "时区要写 IANA 时区名，例如 Asia/Shanghai"],
      [{ timezone: 8 }, "时区要写 IANA 时区名，例如 Asia/Shanghai"],
      // 有一项不对时，另一项对的也不改。
      [
        { defaultModel: "faux/m", timezone: "不是时区" },
        "时区要写 IANA 时区名，例如 Asia/Shanghai",
      ],
    ];
    events.length = 0;
    for (const [body, error] of cases) {
      const res = await web.patch("/api/settings", body);
      assert.deepEqual([res.status, res.body], [400, { error }], JSON.stringify(body));
    }
    assert.deepEqual((await web.get("/api/settings")).body, before);
    assert.deepEqual(events, []);
  });
});
