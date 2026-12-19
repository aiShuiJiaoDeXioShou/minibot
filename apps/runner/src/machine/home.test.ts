import assert from "node:assert/strict";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// 数据目录在 `home.ts` 加载时定下来，所以先设环境变量再加载它。
const dir = mkdtempSync(join(tmpdir(), "minibot-home-"));
process.env.MINIBOT_HOME = dir;
const { loadMachine, machineFile, saveMachine } = await import("./home.ts");

test("没有 machine.json 时每次给一个新的机器 id、没有凭证，不写文件", async () => {
  const first = await loadMachine();
  const second = await loadMachine();
  assert.equal(first.credential, undefined);
  assert.notEqual(first.id, second.id);
  assert.throws(() => statSync(machineFile));
});

test("存下的机器凭证只有自己能读写（600），之后读回同一个 id 和凭证", async () => {
  await saveMachine("m-1", "secret");
  assert.equal(statSync(machineFile).mode & 0o777, 0o600);
  assert.deepEqual(await loadMachine(), { id: "m-1", credential: "secret" });
});

test("权限被放宽过的凭证文件，读的时候改回 600", async () => {
  writeFileSync(machineFile, JSON.stringify({ id: "m-2", credential: "c" }), { mode: 0o644 });
  assert.deepEqual(await loadMachine(), { id: "m-2", credential: "c" });
  assert.equal(statSync(machineFile).mode & 0o777, 0o600);
});

test("文件里只有 id、没有凭证或内容坏了：当成新机器，换一个新的 id", async () => {
  writeFileSync(machineFile, JSON.stringify({ id: "m-3" }));
  const fresh = await loadMachine();
  assert.notEqual(fresh.id, "m-3");
  assert.equal(fresh.credential, undefined);
  writeFileSync(machineFile, "{坏了");
  assert.equal((await loadMachine()).credential, undefined);
});
