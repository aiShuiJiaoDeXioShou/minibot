/**
 * 团队记忆的契约测试：只经 HTTP 接口（`GET /memory`）、`/ws` 的事件和假 runner 的 `call`/`result` 断言现在的行为。
 * `team-memory.service.test.ts` 已经覆盖了三个动作的主要流程；这里补的是交给模型的结果和报错的原文（逐字），以及失败时不发事件。
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { TeamMemoryArgs } from "@minibot/protocol";
import type { Bot, ServerEvent, SessionState, TeamMemory } from "@minibot/protocol/api";
import { testDeps, type TestDeps } from "#testing/app.ts";
import { testClient } from "#testing/client.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { FakeSocket, joinRunner } from "#testing/runner.ts";

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };

type Result = { type: "result"; callId: string; ok: boolean; content?: string; error?: string };

async function until(check: () => boolean | Promise<boolean>, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("等的事情一直没有发生");
    await new Promise((r) => setTimeout(r, 5));
  }
}

// 这一组测试按顺序进行，共用一套 server：主机 m1 上的「主机」Bot 有一次执行中的任务。
describe("团队记忆的契约", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let deps: TestDeps;
  let web: ReturnType<typeof testClient>;
  let host: FakeSocket;
  let hostBot: Bot;
  let jobId: string;
  let page: FakeSocket;
  let callSeq = 0;

  async function call(args: unknown, job = jobId): Promise<Result> {
    const callId = `tm${++callSeq}`;
    host.receive({ type: "call", jobId: job, callId, tool: "team_memory", args });
    const found = () =>
      host.sent.find((m) => m.type === "result" && m.callId === callId) as Result | undefined;
    await until(() => found() !== undefined);
    return found()!;
  }
  const memory = async () => (await web.get<TeamMemory>("/api/memory")).body;
  const memoryEvents = () =>
    (page.sent as ServerEvent[]).filter((e) => e.type === "changed" && e.resource === "memory");

  test("准备：主机连上，老板建账号，给主机 Bot 发一条消息开始一次任务", async () => {
    deps = await testDeps(t.db);
    web = testClient(deps.http);
    host = await joinRunner(deps.hub);
    const setup = await web.post<SessionState>("/api/setup", boss);
    const who = await deps.authenticate(setup.setCookie[0]!.split(";")[0]!);
    page = new FakeSocket();
    deps.events.attach(page.asWebSocket(), who!);
    await web.patch("/api/settings", { defaultModel: "faux/m" });
    await until(async () => (await web.get<Bot[]>("/api/bots")).body.length === 1);
    [hostBot] = (await web.get<Bot[]>("/api/bots")).body as [Bot];
    await web.post(`/api/chats/${hostBot.chatId}/messages`, { text: "记一下约定" });
    jobId = host.sent.filter((m) => m.type === "job").at(-1).jobId;
    assert.deepEqual(await memory(), { text: "", size: 0 });
  });

  test("append：结果里写明字节数和改完的全文，发一次 changed: memory", async () => {
    page.sent.length = 0;
    const first = await call({
      action: "append",
      text: "  - 改配置前先备份  ",
    } satisfies TeamMemoryArgs);
    const text = "- 改配置前先备份";
    assert.deepEqual(first, {
      type: "result",
      callId: first.callId,
      ok: true,
      content: `已更新团队记忆（${Buffer.byteLength(text)} 字节）。系统提示词里的那份是这次任务开始时的，已经旧了；改动之后的全文如下，以它为准：\n\n${text}`,
    });
    assert.deepEqual(memoryEvents(), [{ type: "changed", resource: "memory" }]);
    const now = await memory();
    assert.deepEqual(
      [now.text, now.size, now.updatedBy],
      [text, Buffer.byteLength(text), hostBot.id],
    );

    const second = await call({ action: "append", text: "- 联系人：小王" });
    assert.equal(second.ok, true);
    assert.equal((await memory()).text, "- 改配置前先备份\n\n- 联系人：小王");
  });

  test("read：有内容时原样给出全文", async () => {
    const read = await call({ action: "read" });
    assert.deepEqual(read, {
      type: "result",
      callId: read.callId,
      ok: true,
      content: "- 改配置前先备份\n\n- 联系人：小王",
    });
  });

  test("replace：没找到、出现多次各有原文，不改、不发事件", async () => {
    page.sent.length = 0;
    const missing = await call({ action: "replace", old: "小张", new: "小李" });
    assert.deepEqual(missing, {
      type: "result",
      callId: missing.callId,
      ok: false,
      error: "团队记忆里没有找到要替换的原文，没有改动。先用 read 看现在的全文，原文要逐字一致",
    });
    const twice = await call({ action: "replace", old: "- ", new: "* " });
    assert.deepEqual(twice, {
      type: "result",
      callId: twice.callId,
      ok: false,
      error: "要替换的原文在团队记忆里出现了 2 次，没有改动。多带一些上下文，让它只出现一次",
    });
    assert.deepEqual(memoryEvents(), []);
    assert.equal((await memory()).text, "- 改配置前先备份\n\n- 联系人：小王");
  });

  test("replace：换掉一段；全部删光时结果写明现在是空的", async () => {
    const changed = await call({ action: "replace", old: "小王", new: "小李" });
    const text = "- 改配置前先备份\n\n- 联系人：小李";
    assert.equal(
      changed.content,
      `已更新团队记忆（${Buffer.byteLength(text)} 字节）。系统提示词里的那份是这次任务开始时的，已经旧了；改动之后的全文如下，以它为准：\n\n${text}`,
    );
    await call({ action: "replace", old: "- 联系人：小李", new: "" });
    const emptied = await call({ action: "replace", old: "- 改配置前先备份", new: "" });
    assert.deepEqual(emptied, {
      type: "result",
      callId: emptied.callId,
      ok: true,
      content: "已更新团队记忆，现在是空的。系统提示词里的那份是这次任务开始时的，以这里为准。",
    });
    const now = await memory();
    assert.deepEqual([now.text, now.size, now.updatedBy], ["", 0, hostBot.id]);
    assert.ok(now.updatedAt);
    assert.equal((await call({ action: "read" })).content, "团队记忆是空的。");
  });

  test("任务结束后再调用：失败，原文写明任务已经结束", async () => {
    host.receive({ type: "done", jobId, seq: 1, status: "succeeded" });
    const late = await call({ action: "append", text: "- 晚了" });
    assert.deepEqual(late, {
      type: "result",
      callId: late.callId,
      ok: false,
      error: "任务已经结束或不存在，不能再调用 team_memory",
    });
    assert.equal((await memory()).text, "");
  });
});
