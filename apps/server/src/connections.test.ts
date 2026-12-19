import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, describe, test } from "node:test";
import { type McpArgs, type Result, RESULT_TEXT_MAX } from "@minibot/protocol";
import type { Bot, Connection, MessagePage, Part, ServerEvent } from "@minibot/protocol/api";
import { eq } from "drizzle-orm";
import {
  checkName,
  checkTransport,
  expand,
  jobMcpTools,
  modelNames,
  scrub,
  secretRefs,
  toolReply,
} from "./connections.ts";
import {
  FAKE_PNG,
  FAKE_STDIO_PATH,
  type FakeHttpMcp,
  startFakeHttpMcp,
} from "#testing/mcp-fake.ts";
import { connectionSecrets, connections, machines, messages } from "#core/db/schema/index.ts";
import { joinRunner, FakeSocket } from "#testing/runner.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { testClient } from "#testing/client.ts";
import { testDeps, type TestDeps } from "#testing/app.ts";

const textItem = (t: string) => ({ type: "text", text: t });

describe("名称、设置、值的展开", () => {
  test("名称同技能的规则，最多 32 个字符", () => {
    assert.equal(checkName(" github "), "github");
    assert.equal(checkName("my-svc-2"), "my-svc-2");
    for (const bad of ["GitHub", "-a", "a-", "a--b", "a_b", "我的", "", "a".repeat(33)])
      assert.throws(() => checkName(bad), /连接的名称/, bad);
  });

  test("设置：地址、请求头、命令、环境变量和 ${…} 的写法", () => {
    assert.deepEqual(checkTransport({ kind: "http", url: " https://x.com/mcp " }), {
      kind: "http",
      url: "https://x.com/mcp",
      headers: {},
    });
    const ok = { Authorization: "Bearer ${secret:GH_TOKEN}", "X-Env": "${env:HOME}/a" };
    assert.equal(checkTransport({ kind: "http", url: "http://a", headers: ok }).kind, "http");
    const bad: [Parameters<typeof checkTransport>[0], RegExp][] = [
      [{ kind: "http", url: "ftp://a" }, /http:\/\/ 或 https:\/\//],
      [{ kind: "http", url: "https://a?t=${secret:T}" }, /地址里不能写/],
      [{ kind: "http", url: "https://a", headers: { "a b": "x" } }, /请求头的名称不对/],
      [{ kind: "http", url: "https://a", headers: { A: "${secret:gh}" } }, /只能用大写字母/],
      [{ kind: "http", url: "https://a", headers: { A: "${secret:GH" } }, /没有写完整/],
      [{ kind: "http", url: "https://a", headers: { A: "a\nb" } }, /换行/],
      [{ kind: "stdio", command: "x", args: ["${secret:T}"] }, /参数里不能写/],
      [{ kind: "stdio", command: "x", env: { "1A": "x" } }, /环境变量的名称不对/],
    ];
    for (const [t, pattern] of bad) assert.throws(() => checkTransport(t), pattern);
  });

  test("引用的凭证、展开、抹掉", () => {
    assert.deepEqual(secretRefs({ A: "${secret:B} ${secret:A}", C: "${secret:B}", D: "x" }), [
      "A",
      "B",
    ]);
    const hidden = new Set<string>();
    const secrets = new Map([["T", "s3cret"]]);
    assert.equal(
      expand("Bearer ${secret:T} ${env:U}", secrets, { U: "u-val" }, hidden),
      "Bearer s3cret u-val",
    );
    assert.deepEqual([...hidden], ["s3cret", "u-val"]);
    assert.throws(() => expand("${env:NOPE}", secrets, {}, hidden), /环境变量 NOPE/);
    assert.throws(() => expand("${secret:X}", secrets, {}, hidden), /凭证 X 还没有填/);
    assert.equal(scrub("token s3cret 和 s3cret2", ["s3cret", "s3cret2"]), "token *** 和 ***");
  });

  test("${env:…} 取不到 server 自己的数据库地址、加入密钥和模型凭证", () => {
    const env = {
      DATABASE_URL: "postgres://u:pw@h/db",
      MINIBOT_JOIN_KEY: "jk",
      PGPASSWORD: "pgpw",
      OPENAI_API_KEY: "sk-x",
      GH_HOST: "github.example.com",
    };
    const reserved = new Set(["OPENAI_API_KEY"]);
    for (const name of ["DATABASE_URL", "MINIBOT_JOIN_KEY", "PGPASSWORD", "OPENAI_API_KEY"]) {
      const hidden = new Set<string>();
      assert.throws(
        () => expand(`X \${env:${name}}`, new Map(), env, hidden, reserved),
        new RegExp(`环境变量 ${name} 是 server 自己用的`),
      );
      assert.equal(hidden.size, 0);
    }
    assert.equal(
      expand("${env:GH_HOST}", new Map(), env, new Set(), reserved),
      "github.example.com",
    );
  });

  test("交给模型的名字：重名时加哈希", () => {
    const names = modelNames([
      { connection: "a.b", tool: "x" },
      { connection: "a_b", tool: "x" },
      { connection: "gh", tool: "search" },
    ]);
    assert.equal(names[0], "mcp__a_b__x");
    assert.match(names[1]!, /^mcp__a_b__x_[0-9a-f]{8}$/);
    assert.equal(names[2], "mcp__gh__search");
  });

  test("调用结果：文字截断、图片的张数和大小、别的内容写成一行、出错时抛", () => {
    const long = toolReply(
      { content: [textItem("x".repeat(RESULT_TEXT_MAX + 5))], isError: false },
      [],
    );
    assert.match(long.content, /结果太长，后面 5 个字符没有带上/);
    const image = { type: "image", data: FAKE_PNG, mimeType: "image/png" };
    const many = toolReply(
      { content: [textItem("图"), ...Array.from({ length: 5 }, () => image)], isError: false },
      [],
    );
    assert.equal(many.images?.length, 4);
    assert.match(many.content, /一次最多 4 张/);
    const big = { ...image, data: "A".repeat(8 * 1024 * 1024) };
    assert.match(toolReply({ content: [big], isError: false }, []).content, /超过 5 MB/);
    const other = toolReply(
      {
        content: [
          { type: "audio", data: "x" },
          { type: "resource_link", uri: "file:///a", name: "a" },
        ],
        isError: false,
      },
      [],
    );
    assert.match(other.content, /audio 类型的内容/);
    assert.match(other.content, /资源链接：a file:\/\/\/a/);
    assert.equal(
      toolReply({ content: [], isError: false, structuredContent: { a: 1 } }, []).content,
      '{"a":1}',
    );
    assert.throws(
      () => toolReply({ content: [textItem("坏了 tok")], isError: true }, ["tok"]),
      /^Error: 坏了 \*\*\*$/,
    );
  });
});

const boss = { name: "老板", email: "boss@example.com", password: "password123" };
const TOKEN = "tok-9f8e7d6c5b4a";

async function until(check: () => boolean | Promise<boolean>, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("等太久了");
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("连接（MCP）", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let deps: TestDeps;
  let web: ReturnType<typeof testClient>;
  let host: FakeSocket;
  let hostBot: Bot;
  let other: Bot;
  let fake: FakeHttpMcp;
  let ownJob: string;
  const events: ServerEvent[] = [];
  let callSeq = 0;
  const seqs = new Map<string, number>();
  const next = (jobId: string) => {
    seqs.set(jobId, (seqs.get(jobId) ?? 0) + 1);
    return seqs.get(jobId)!;
  };

  after(async () => {
    await deps?.connections.close();
    await fake?.stop();
  });

  const lastJob = () => host.sent.filter((m) => m.type === "job").at(-1);
  async function call(jobId: string, tool: "mcp" | "mcp_tool", args: unknown): Promise<Result> {
    const callId = `c${++callSeq}`;
    host.receive({ type: "call", jobId, callId, tool, args });
    const found = () => host.sent.find((m) => m.type === "result" && m.callId === callId);
    await until(() => found() !== undefined, 15_000);
    return found();
  }
  const mcp = async (args: McpArgs, jobId = ownJob) => {
    const result = await call(jobId, "mcp", args);
    assert.equal(result.ok, true, result.ok ? "" : result.error);
    return result as Extract<Result, { ok: true }>;
  };
  const mcpFails = async (args: McpArgs, pattern: RegExp, jobId = ownJob) => {
    const result = await call(jobId, "mcp", args);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error, pattern);
  };
  const list = async () => (await web.get<Connection[]>("/api/connections")).body;
  const find = async (name: string) => (await list()).find((c) => c.name === name)!;
  const page = async (chatId: string) =>
    (await web.get<MessagePage>(`/api/chats/${chatId}/messages?limit=200`)).body.messages;
  const finish = async (jobId: string) => {
    host.receive({ type: "done", jobId, seq: next(jobId), status: "succeeded" });
    await deps.runs.settled();
  };
  const ask = async (text: string, bot = hostBot) => {
    await web.post(`/api/chats/${bot.chatId}/messages`, { text });
    return lastJob();
  };

  test("准备：一台机器、两个 Bot，一个要 Authorization 才放行的服务", async () => {
    fake = await startFakeHttpMcp({ auth: `Bearer ${TOKEN}` });
    deps = await testDeps(t.db);
    const browser = new FakeSocket();
    deps.events.attach(browser.asWebSocket(), { sessionId: "s", member: { ...boss, id: "u" } });
    browser.send = (text) => void events.push(JSON.parse(text));
    web = testClient(deps.http);
    host = await joinRunner(deps.hub);
    await deps.persist.settled();
    await web.post("/api/setup", boss);
    await web.patch("/api/settings", { defaultModel: "faux/m" });
    [hostBot] = (await web.get<Bot[]>("/api/bots")).body as [Bot];
    other = (await web.post<Bot>("/api/bots", { machineId: "m1", name: "db-01", prompt: "" })).body;
    ownJob = (await ask("接上 fake 服务")).jobId;
  });

  test("add 要凭证的：状态是等待凭证，回复里加一张卡片，结果里写明缺什么，接口里带卡片的位置", async () => {
    events.length = 0;
    const result = await mcp({
      action: "add",
      name: "fake",
      transport: {
        kind: "http",
        url: fake.url,
        headers: { Authorization: "Bearer ${secret:FAKE_TOKEN}" },
      },
      secretHints: { FAKE_TOKEN: "在 fake 的设置页生成" },
    });
    assert.match(result.content, /已添加你自己的连接 fake。连接 fake 在等待凭证：FAKE_TOKEN/);
    assert.deepEqual(result.mcpTools, []);
    const card = deps.hub.job(ownJob)!.parts.at(-1);
    assert.deepEqual(card, {
      kind: "secret",
      connectionId: card?.kind === "secret" ? card.connectionId : "",
      connection: "fake",
      name: "FAKE_TOKEN",
      hint: "在 fake 的设置页生成",
      state: "waiting",
    });
    const row = await find("fake");
    assert.equal(row.status, "waiting");
    assert.deepEqual(row.secrets, [{ name: "FAKE_TOKEN", filled: false }]);
    assert.deepEqual(row.owner, { kind: "bot", botId: hostBot.id });
    const [reply] = (await page(hostBot.chatId)).filter((m) => m.run?.id === ownJob);
    assert.deepEqual(row.card, { chatId: hostBot.chatId, messageId: reply!.id });
    assert.ok(events.some((e) => e.type === "changed" && e.resource === "connections"));
    await mcpFails(
      { action: "add", name: "fake", transport: { kind: "http", url: fake.url } },
      /已经有一条你自己的连接叫 fake/,
    );
    await mcpFails(
      { action: "add", name: "Fake", transport: { kind: "http", url: fake.url } },
      /小写字母/,
    );
  });

  test("填凭证：名称不对 404、空值 400；填了之后卡片变成已填写，去连并以 Bot 的名义发一行结果", async () => {
    await finish(ownJob);
    const row = await find("fake");
    const path = `/api/connections/${row.id}/secrets`;
    assert.equal(
      (await web.put(`/api/connections/nope/secrets/FAKE_TOKEN`, { value: "x" })).status,
      404,
    );
    assert.equal((await web.put(`${path}/OTHER`, { value: "x" })).status, 404);
    assert.equal((await web.put(`${path}/FAKE_TOKEN`, { value: "" })).status, 400);
    assert.equal((await web.put(`${path}/FAKE_TOKEN`, { value: "x".repeat(10_001) })).status, 400);
    events.length = 0;
    assert.equal((await web.put(`${path}/FAKE_TOKEN`, { value: TOKEN })).status, 200);
    const filled = events.find((e) => e.type === "part");
    assert.equal(
      filled?.type === "part" && filled.part.kind === "secret" && filled.part.state,
      "filled",
    );
    await until(async () => (await find("fake")).status === "connected");
    await until(async () =>
      (await page(hostBot.chatId)).some((m) => m.parts[0]?.kind === "secret-filled"),
    );
    const line = (await page(hostBot.chatId)).find((m) => m.parts[0]?.kind === "secret-filled")!;
    assert.deepEqual(line.author, { kind: "bot", id: hostBot.id });
    assert.equal(line.run, undefined);
    const part = line.parts[0] as Extract<Part, { kind: "secret-filled" }>;
    assert.deepEqual(part.result, { ok: true, tools: 6 });
    assert.equal(fake.authorizations.at(-1), `Bearer ${TOKEN}`);
    const connected = await find("fake");
    assert.equal(connected.secrets[0]!.filled, true);
    assert.equal(connected.card, undefined);
    assert.equal(connected.tools.length, 6);
    assert.equal(connected.tools[0]!.modelName, "mcp__fake__echo");
    // 值不出现在接口、消息、连接表里。
    const everything = JSON.stringify([
      await list(),
      await page(hostBot.chatId),
      await t.db.select().from(connections),
    ]);
    assert.ok(!everything.includes(TOKEN));
  });

  test("下一次任务带上工具；调用：文字、图片、超长、出错、没有的工具", async () => {
    const job = await ask("用 fake 查一下");
    const names = job.mcpTools.map((tool: { name: string }) => tool.name);
    assert.deepEqual(names, [
      "mcp__fake__echo",
      "mcp__fake__fail",
      "mcp__fake__image",
      "mcp__fake__long",
      "mcp__fake__env",
      "mcp__fake__slow",
    ]);
    host.receive({
      type: "event",
      jobId: job.jobId,
      seq: next(job.jobId),
      event: { kind: "tool_start", id: "t1", name: "mcp__fake__echo", args: { text: "hi" } },
    });
    const started = deps.hub.job(job.jobId)!.parts.at(-1);
    assert.equal(started?.kind === "tool" && started.mcp?.tool, "echo");
    const echo = await call(job.jobId, "mcp_tool", {
      name: "mcp__fake__echo",
      arguments: { text: `你好 ${TOKEN}` },
    });
    assert.deepEqual(echo, { type: "result", callId: echo.callId, ok: true, content: "你好 ***" });
    const image = await call(job.jobId, "mcp_tool", { name: "mcp__fake__image", arguments: {} });
    assert.deepEqual(image.ok && image.images, [{ mime: "image/png", data: FAKE_PNG }]);
    const long = await call(job.jobId, "mcp_tool", { name: "mcp__fake__long", arguments: {} });
    assert.match(long.ok ? long.content : "", /结果太长，后面 50000 个字符没有带上/);
    const fail = await call(job.jobId, "mcp_tool", { name: "mcp__fake__fail", arguments: {} });
    assert.deepEqual(fail.ok ? "" : fail.error, "出错了：参数不对");
    const none = await call(job.jobId, "mcp_tool", { name: "mcp__fake__nope", arguments: {} });
    assert.match(none.ok ? "" : none.error, /这次任务里没有工具 mcp__fake__nope/);
    await finish(job.jobId);
  });

  test("本机命令：同一次任务里加上就能用，子进程拿不到 server 的环境变量；list 不带值", async () => {
    process.env.FAKE_SECRET_ENV = "env-value-123";
    const job = await ask("加一个本机的");
    const result = await mcp(
      {
        action: "add",
        name: "local",
        transport: {
          kind: "stdio",
          command: process.execPath,
          args: [FAKE_STDIO_PATH],
          env: { GIVEN: "${env:FAKE_SECRET_ENV}", PLAIN: "plain-value" },
        },
      },
      job.jobId,
    );
    assert.match(result.content, /连接 local 已连上，提供 6 个工具/);
    assert.match(result.content, /现在就可以调用它的工具：mcp__local__echo/);
    assert.ok(result.mcpTools?.some((tool) => tool.name === "mcp__local__env"));
    const env = (name: string) =>
      call(job.jobId, "mcp_tool", { name: "mcp__local__env", arguments: { name } });
    assert.equal(((await env("DATABASE_URL")) as { content: string }).content, "没有");
    assert.equal(((await env("GIVEN")) as { content: string }).content, "***");
    assert.equal(((await env("PLAIN")) as { content: string }).content, "plain-value");
    const listed = (await mcp({ action: "list" }, job.jobId)).content;
    assert.match(listed, /- local（你自己的，本机命令）\n {2}命令：.* \n?/);
    assert.match(listed, /环境变量：GIVEN、PLAIN（值不显示）/);
    assert.match(listed, /请求头：Authorization（值不显示）/);
    assert.ok(
      !listed.includes("env-value-123") &&
        !listed.includes("plain-value") &&
        !listed.includes(TOKEN),
    );
    // 结束任务时 mcp 那一行带上 connection 字段。
    host.receive({
      type: "event",
      jobId: job.jobId,
      seq: next(job.jobId),
      event: {
        kind: "tool_start",
        id: "m1",
        name: "mcp",
        args: { action: "disable", name: "local" },
      },
    });
    await mcp({ action: "disable", name: "local" }, job.jobId);
    host.receive({
      type: "event",
      jobId: job.jobId,
      seq: next(job.jobId),
      event: { kind: "tool_end", id: "m1", ok: true, output: "已停用" },
    });
    const line = deps.hub.job(job.jobId)!.parts.find((p) => p.kind === "tool" && p.id === "m1");
    assert.deepEqual(line?.kind === "tool" && line.connection, {
      action: "disable",
      name: "local",
      owner: { kind: "bot", botId: hostBot.id },
    });
    assert.equal((await find("local")).status, "disabled");
    await mcpFails({ action: "reconnect", name: "local" }, /已停用，先用 enable 启用/, job.jobId);
    assert.match((await mcp({ action: "enable", name: "local" }, job.jobId)).content, /已连上/);
    await finish(job.jobId);
  });

  test("断开后自动重连：命令被结束、远程服务挂掉再恢复", async () => {
    const out = execFileSync("pgrep", ["-P", String(process.pid), "-f", "mcp-fake"]).toString();
    for (const pid of out.split("\n").filter(Boolean)) process.kill(Number(pid), "SIGKILL");
    await until(async () => (await find("local")).status === "error");
    assert.match((await find("local")).error!, /连接断开：命令退出了/);
    await until(async () => (await find("local")).status === "connected", 10_000);

    await fake.stop();
    const job = await ask("再查一次");
    const failed = await call(job.jobId, "mcp_tool", {
      name: "mcp__fake__echo",
      arguments: { text: "x" },
    });
    assert.match(failed.ok ? "" : failed.error, /调用 fake 的 echo 失败：连不上/);
    assert.equal((await find("fake")).status, "error");
    await fake.restart();
    await until(async () => (await find("fake")).status === "connected", 10_000);
    await finish(job.jobId);
  });

  test("update：改名、换设置；不再引用的凭证删掉、卡片作废，新引用的加卡片；request_secret 再要一张", async () => {
    const job = await ask("改一下");
    await mcpFails({ action: "update", name: "fake" }, /至少要改/, job.jobId);
    await mcpFails({ action: "update", name: "nope", rename: "x" }, /没有连接 nope/, job.jobId);
    const card = await mcp(
      { action: "request_secret", name: "fake", secret: "FAKE_TOKEN", hint: "换一个" },
      job.jobId,
    );
    assert.match(card.content, /放了一张凭证卡片（fake 的 FAKE_TOKEN）/);
    await mcpFails(
      { action: "request_secret", name: "fake", secret: "OTHER" },
      /没有引用/,
      job.jobId,
    );
    const result = await mcp(
      {
        action: "update",
        name: "fake",
        rename: "fake2",
        transport: {
          kind: "http",
          url: fake.url,
          headers: { Authorization: "Bearer ${secret:NEW_TOKEN}" },
        },
      },
      job.jobId,
    );
    assert.match(result.content, /已修改连接 fake，改名为 fake2。连接 fake2 在等待凭证：NEW_TOKEN/);
    const parts = deps.hub.job(job.jobId)!.parts.filter((p) => p.kind === "secret");
    assert.deepEqual(
      parts.map((p) => p.kind === "secret" && [p.name, p.state]),
      [
        ["FAKE_TOKEN", "void"],
        ["NEW_TOKEN", "waiting"],
      ],
    );
    const id = (await find("fake2")).id;
    const left = await t.db
      .select()
      .from(connectionSecrets)
      .where(eq(connectionSecrets.connectionId, id));
    assert.equal(left.length, 0);
    await finish(job.jobId);
  });

  test("本机命令类型的连接只有主机上的 Bot 能加、能改命令；别的机器上的 Bot 能加远程的", async () => {
    await t.db.insert(machines).values({
      id: "m2",
      name: "backup-01",
      os: "linux",
      arch: "x64",
      runnerVersion: "0",
      credentialHash: "x",
    });
    const far = { jobId: "far", machineId: "m2", botId: other.id, sessionId: "far" };
    const command = { kind: "stdio" as const, command: process.execPath, args: [FAKE_STDIO_PATH] };
    await assert.rejects(
      deps.connections.handle(far, { action: "add", name: "far-cmd", transport: command }),
      /只有在主机上干活的 Bot 能添加和修改/,
    );
    assert.equal((await list()).filter((c) => c.name === "far-cmd").length, 0);
    const added = await deps.connections.handle(far, {
      action: "add",
      name: "far-http",
      transport: { kind: "http", url: fake.url, headers: {} },
    });
    assert.match(typeof added === "string" ? added : added.content, /已添加你自己的连接 far-http/);
    await assert.rejects(
      deps.connections.handle(far, { action: "update", name: "far-http", transport: command }),
      /只有在主机上干活的 Bot 能添加和修改/,
    );
    await deps.connections.handle(far, { action: "remove", name: "far-http" });
  });

  test("团队共享的另一个 Bot 也能用；同名时用自己的", async () => {
    const job = await ask("加一个团队的");
    await mcp(
      {
        action: "add",
        name: "shared",
        owner: "team",
        transport: { kind: "stdio", command: process.execPath, args: [FAKE_STDIO_PATH] },
      },
      job.jobId,
    );
    await finish(job.jobId);
    const tools = await jobMcpTools(t.db, other.id);
    assert.ok(tools.some((tool) => tool.name === "mcp__shared__echo"));
    assert.ok(!tools.some((tool) => tool.connection === "local"));
    const theirs = await ask("加一个同名的", other);
    await mcp(
      {
        action: "add",
        name: "shared",
        transport: { kind: "stdio", command: process.execPath, args: [FAKE_STDIO_PATH] },
      },
      theirs.jobId,
    );
    const own = (await find("shared")) && (await list()).filter((c) => c.name === "shared");
    assert.equal(own.length, 2);
    const mine = (await jobMcpTools(t.db, other.id)).filter((tool) => tool.connection === "shared");
    assert.ok(
      mine.every((tool) => own.find((c) => c.id === tool.connectionId)!.owner.kind === "bot"),
    );
    await finish(theirs.jobId);
  });

  test("${env:…} 不存在时出错、不重试；remove 删掉连接和它的凭证，还在等的卡片作废", async () => {
    const job = await ask("再加两个");
    const bad = await mcp(
      {
        action: "add",
        name: "noenv",
        transport: { kind: "http", url: fake.url, headers: { A: "${env:NO_SUCH_ENV_FOR_TEST}" } },
      },
      job.jobId,
    );
    assert.match(bad.content, /连不上：环境变量 NO_SUCH_ENV_FOR_TEST 在 server 的进程里不存在/);
    const removed = await mcp({ action: "remove", name: "fake2" }, job.jobId);
    assert.match(removed.content, /已删除你自己的连接 fake2/);
    const cards = deps.hub.job(job.jobId)!.parts.filter((p) => p.kind === "secret");
    assert.equal(cards.length, 0);
    await finish(job.jobId);
    const all = (await page(hostBot.chatId))
      .flatMap((m) => m.parts)
      .filter((p) => p.kind === "secret");
    assert.ok(all.every((p) => p.kind === "secret" && p.state !== "waiting"));
    assert.equal(
      (await list()).some((c) => c.name === "fake2"),
      false,
    );
  });

  test("鉴权失败（凭证填错）时不再每分钟重连，换了凭证再连", async () => {
    const job = await ask("接一个凭证会填错的服务");
    await mcp(
      {
        action: "add",
        name: "wrongkey",
        transport: {
          kind: "http",
          url: fake.url,
          headers: { Authorization: "Bearer ${secret:WRONG_KEY}" },
        },
      },
      job.jobId,
    );
    await finish(job.jobId);
    const { id } = await find("wrongkey");
    await web.put(`/api/connections/${id}/secrets/WRONG_KEY`, { value: "not-the-token" });
    await until(async () => (await find("wrongkey")).status === "error");
    assert.match((await find("wrongkey")).error ?? "", /鉴权失败（HTTP 401）.*不再自动重连/);
    // 退避的第一次重试在 1 秒后、第二次在 3 秒后：等过这两次，服务没有再收到请求。
    const tries = fake.authorizations.length;
    await new Promise((r) => setTimeout(r, 3500));
    assert.equal(fake.authorizations.length, tries);
    await web.put(`/api/connections/${id}/secrets/WRONG_KEY`, { value: TOKEN });
    await until(async () => (await find("wrongkey")).status === "connected");
  });

  test("删除 Bot：它自己的连接被级联删掉，进程里的连接也断开", async () => {
    assert.ok((await list()).some((c) => c.owner.kind === "bot" && c.owner.botId === other.id));
    await web.delete(`/api/bots/${other.id}`);
    assert.ok(!(await list()).some((c) => c.owner.kind === "bot" && c.owner.botId === other.id));
    const rows = await t.db.select().from(messages);
    assert.ok(rows.length > 0);
  });
});
