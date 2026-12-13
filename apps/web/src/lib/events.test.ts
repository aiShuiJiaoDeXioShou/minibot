import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bot, Machine, ServerEvent } from "@minibot/protocol/api";
import { applyEvent, type EventCache, parseEvent, refreshAfterConnect } from "./events.ts";
import { keys } from "./keys.ts";

/** 假的缓存：数据放在 Map 里，记下被作废的键。 */
function fakeCache(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const invalidated: string[] = [];
  const predicates: ((query: { state: { dataUpdatedAt: number } }) => boolean)[] = [];
  const cache: EventCache = {
    setQueryData<T>(key: readonly unknown[], update: (old: T | undefined) => T | undefined) {
      const next = update(data.get(JSON.stringify(key)) as T | undefined);
      if (next !== undefined) data.set(JSON.stringify(key), next);
    },
    invalidateQueries(filters) {
      if (filters.queryKey) invalidated.push(JSON.stringify(filters.queryKey));
      if (filters.predicate) predicates.push(filters.predicate);
    },
  };
  return {
    cache,
    invalidated,
    predicates,
    get: <T>(key: readonly unknown[]) => data.get(JSON.stringify(key)) as T | undefined,
  };
}

const k = (key: readonly unknown[]) => JSON.stringify(key);

const machine = (id: string, online: boolean): Machine => ({
  id,
  name: id,
  online,
  isHost: id === "host",
  os: "Ubuntu 24.04",
  arch: "x64",
  runnerVersion: "0.1.0",
  lastSeenAt: 1,
  ledger: "",
  running: 0,
});

const bot = (id: string, running: boolean): Bot => ({
  id,
  name: id,
  machineId: "host",
  prompt: "",
  chatId: `c-${id}`,
  memory: "",
  running,
});

test("machine：改这台机器的在线状态和最后在线时间，别的机器不动", () => {
  const c = fakeCache({ [k(keys.machines)]: [machine("host", true), machine("fs", true)] });
  applyEvent(c.cache, { type: "machine", machineId: "fs", online: false, lastSeenAt: 99 });
  const machines = c.get<Machine[]>(keys.machines)!;
  assert.deepEqual(
    machines.map((m) => [m.id, m.online, m.lastSeenAt]),
    [
      ["host", true, 1],
      ["fs", false, 99],
    ],
  );
  assert.deepEqual(c.invalidated, []);
});

test("machine：列表里没有这台机器（刚加入）时重新取机器列表", () => {
  const c = fakeCache({ [k(keys.machines)]: [machine("host", true)] });
  applyEvent(c.cache, { type: "machine", machineId: "new", online: true, lastSeenAt: 5 });
  assert.deepEqual(c.invalidated, [k(keys.machines)]);
  assert.equal(c.get<Machine[]>(keys.machines)!.length, 1);
});

test("machine：机器列表还没取过时不凭空造出数据", () => {
  const c = fakeCache();
  applyEvent(c.cache, { type: "machine", machineId: "fs", online: true, lastSeenAt: 5 });
  assert.equal(c.get(keys.machines), undefined);
});

test("changed：每种资源作废各自的缓存，例行任务只作废那个 Bot 的", () => {
  const c = fakeCache();
  const events: ServerEvent[] = [
    { type: "changed", resource: "machines" },
    { type: "changed", resource: "bots" },
    { type: "changed", resource: "chats" },
    { type: "changed", resource: "members" },
    { type: "changed", resource: "settings" },
    { type: "changed", resource: "memory" },
    { type: "changed", resource: "providers" },
    { type: "changed", resource: "routines", botId: "b1" },
  ];
  for (const event of events) applyEvent(c.cache, event);
  assert.deepEqual(c.invalidated, [
    k(keys.machines),
    k(keys.bots),
    k(keys.chats),
    k(keys.members),
    k(keys.settings),
    k(keys.memory),
    k(keys.providers),
    k(keys.routines("b1")),
  ]);
});

test("run：恢复成执行中时直接标上这个 Bot，并重新取机器列表", () => {
  const c = fakeCache({ [k(keys.bots)]: [bot("a", false), bot("b", false)] });
  applyEvent(c.cache, {
    type: "run",
    chatId: "c-a",
    messageId: "m1",
    botId: "a",
    run: { id: "r1", status: "running", startedAt: 1 },
  });
  assert.deepEqual(
    c.get<Bot[]>(keys.bots)!.map((b) => b.running),
    [true, false],
  );
  assert.deepEqual(c.invalidated, [k(keys.machines)]);
});

test("run：任务结束时不直接去掉标记，而是重新取 Bot 列表", () => {
  const c = fakeCache({ [k(keys.bots)]: [bot("a", true)] });
  applyEvent(c.cache, {
    type: "run",
    chatId: "c-a",
    messageId: "m1",
    botId: "a",
    run: { id: "r1", status: "succeeded", startedAt: 1, endedAt: 2 },
  });
  assert.equal(c.get<Bot[]>(keys.bots)![0]!.running, true);
  assert.deepEqual(c.invalidated, [k(keys.bots), k(keys.machines)]);
});

test("login：只有完成时才重新取 provider 和设置", () => {
  const c = fakeCache();
  applyEvent(c.cache, {
    type: "login",
    loginId: "l1",
    providerId: "deepseek",
    step: { kind: "waiting", message: "正在验证…" },
  });
  assert.deepEqual(c.invalidated, []);
  applyEvent(c.cache, {
    type: "login",
    loginId: "l1",
    providerId: "deepseek",
    step: { kind: "done", message: "已接入" },
  });
  assert.deepEqual(c.invalidated, [k(keys.providers), k(keys.settings)]);
});

test("对话的事件这次不改任何缓存", () => {
  const c = fakeCache({ [k(keys.bots)]: [bot("a", false)] });
  applyEvent(c.cache, { type: "part.delta", chatId: "c", messageId: "m", index: 0, text: "好" });
  applyEvent(c.cache, {
    type: "part",
    chatId: "c",
    messageId: "m",
    index: 0,
    part: { kind: "text", text: "好" },
  });
  assert.deepEqual(c.invalidated, []);
  assert.equal(c.get<Bot[]>(keys.bots)![0]!.running, false);
});

test("refreshAfterConnect：只作废已经取到过数据的缓存", () => {
  const c = fakeCache();
  refreshAfterConnect(c.cache);
  assert.equal(c.predicates.length, 1);
  assert.equal(c.predicates[0]!({ state: { dataUpdatedAt: 0 } }), false);
  assert.equal(c.predicates[0]!({ state: { dataUpdatedAt: 1765700000000 } }), true);
});

test("parseEvent：认识的事件原样返回，其余的都忽略", () => {
  assert.deepEqual(parseEvent('{"type":"changed","resource":"bots"}'), {
    type: "changed",
    resource: "bots",
  });
  assert.equal(parseEvent("不是 JSON"), undefined);
  assert.equal(parseEvent('{"type":"将来才有的事件"}'), undefined);
  assert.equal(parseEvent("null"), undefined);
  assert.equal(parseEvent('"changed"'), undefined);
  assert.equal(parseEvent(new ArrayBuffer(2)), undefined);
});
