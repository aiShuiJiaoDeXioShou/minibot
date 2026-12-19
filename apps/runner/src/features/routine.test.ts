import assert from "node:assert/strict";
import { test } from "node:test";
import { type RoutineArgs, parseRunnerMessage } from "@minibot/protocol";
import { routineTool } from "./routine.ts";

// 记下工具交给 `call` 的参数，并确认它能通过 server 入口处的校验：通不过的 `call` 会被 server 丢掉，工具只能等到超时。
function setup() {
  const seen: RoutineArgs[] = [];
  const tool = routineTool(async (args) => {
    const msg = { type: "call", jobId: "j1", callId: "c1", tool: "routine", args };
    assert.ok(parseRunnerMessage(JSON.stringify(msg)), JSON.stringify(args));
    seen.push(args);
    return "好了";
  });
  return { seen, tool };
}

test("create：平铺的参数整理成协议里的结构，没用到的空字段当作没写", async () => {
  const { seen, tool } = setup();
  const base = { action: "create", name: " 巡检 ", instruction: "查磁盘" };
  assert.equal(await tool.execute({ ...base, cron: "0 9 * * 1-5", id: "", at: "" }), "好了");
  await tool.execute({ ...base, at: "2027-01-05T09:00:00", timezone: "Asia/Shanghai" });
  await tool.execute({ ...base, webhook: true });
  await tool.execute({ ...base, cron: "0 9 * * *", webhook: true, removeSchedule: false });
  const created = { action: "create", name: "巡检", instruction: "查磁盘" };
  assert.deepEqual(seen, [
    { ...created, schedule: { cron: "0 9 * * 1-5" }, webhook: false },
    {
      ...created,
      schedule: { at: "2027-01-05T09:00:00", timezone: "Asia/Shanghai" },
      webhook: false,
    },
    { ...created, webhook: true },
    { ...created, schedule: { cron: "0 9 * * *" }, webhook: true },
  ]);
});

test("list、update、delete", async () => {
  const { seen, tool } = setup();
  await tool.execute({ action: "list", name: "多余的字段" });
  await tool.execute({ action: "update", id: "r1", instruction: "查磁盘和内存" });
  await tool.execute({ action: "update", id: "r1", cron: "0 8 * * *", webhook: false });
  await tool.execute({ action: "update", id: "r1", removeSchedule: true });
  await tool.execute({ action: "delete", id: "r1" });
  assert.deepEqual(seen, [
    { action: "list" },
    { action: "update", id: "r1", instruction: "查磁盘和内存" },
    { action: "update", id: "r1", schedule: { cron: "0 8 * * *" }, webhook: false },
    { action: "update", id: "r1", schedule: null },
    { action: "delete", id: "r1" },
  ]);
});

test("能在本地判断的错误直接抛给模型，不发给 server", async () => {
  const { seen, tool } = setup();
  const create = { action: "create", name: "巡检", instruction: "查磁盘" };
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ action: "create", name: "巡检", cron: "0 9 * * *" }, /需要 name 和 instruction/],
    [create, /至少要有一种触发方式/],
    [{ ...create, webhook: false }, /至少要有一种触发方式/],
    [{ ...create, cron: "0 9 * * *", at: "2027-01-05T09:00:00" }, /只能写一个/],
    [{ ...create, timezone: "Asia/Shanghai", webhook: true }, /timezone 要和/],
    [{ action: "update", name: "新名字" }, /update 需要 id/],
    [{ action: "update", id: "r1" }, /至少要写一个/],
    [{ action: "update", id: "r1", cron: "0 9 * * *", removeSchedule: true }, /removeSchedule/],
    [{ action: "delete", id: " " }, /delete 需要 id/],
    [{ action: "run" }, /action 只能是/],
  ];
  for (const [params, message] of cases) await assert.rejects(tool.execute(params), message);
  assert.equal(seen.length, 0);
});

test("server 的失败和停止信号原样传给调用方", async () => {
  const abort = new AbortController();
  let got: AbortSignal | undefined;
  const tool = routineTool(async (_args, signal) => {
    got = signal;
    throw new Error("没有这条例行任务");
  });
  await assert.rejects(tool.execute({ action: "delete", id: "r9" }, abort.signal), {
    message: "没有这条例行任务",
  });
  assert.equal(got, abort.signal);
});
