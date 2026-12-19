import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { truncate } from "./shared.ts";
import { tools } from "./tools.ts";

const tool = (name: string) => tools.find((t) => t.name === name)!;
const dir = mkdtempSync(join(tmpdir(), "minibot-tools-"));

test("bash 返回输出，退出码不为 0 时抛错", async () => {
  assert.equal(await tool("bash").execute({ command: "echo 你好" }), "你好\n");
  await assert.rejects(
    tool("bash").execute({ command: "echo 坏了; exit 3" }),
    /坏了[\s\S]*退出码 3/,
  );
});

test("bash 停止时结束整个进程组", async () => {
  const abort = new AbortController();
  const started = Date.now();
  const run = tool("bash").execute({ command: "sleep 30 & sleep 30" }, abort.signal);
  setTimeout(() => abort.abort(), 100);
  await assert.rejects(run, /已停止/);
  assert.ok(Date.now() - started < 5000);
});

test("edit 只替换唯一的一处，不唯一或找不到时抛错", async () => {
  const file = join(dir, "a.conf");
  writeFileSync(file, "port=80\nhost=a\nhost=b\n");
  await tool("edit").execute({ path: file, oldText: "port=80", newText: "port=$&8080" });
  assert.equal(readFileSync(file, "utf8"), "port=$&8080\nhost=a\nhost=b\n");
  await assert.rejects(tool("edit").execute({ path: file, oldText: "host=", newText: "" }), /2 次/);
  await assert.rejects(
    tool("edit").execute({ path: file, oldText: "nope", newText: "" }),
    /没有找到/,
  );
});

test("同一个文件上并行的几次 edit 都生效，不会互相覆盖", async () => {
  const file = join(dir, "b.conf");
  writeFileSync(file, "listen 9090;\nsize 200m;\nname a;\n");
  // 模型常在同一批工具调用里对一个文件发出多个 edit，pi 默认并行执行它们。
  await Promise.all([
    tool("edit").execute({ path: file, oldText: "listen 9090;", newText: "listen 8080;" }),
    tool("edit").execute({ path: file, oldText: "size 200m;", newText: "size 50m;" }),
    tool("edit").execute({ path: file, oldText: "name a;", newText: "name b;" }),
  ]);
  assert.equal(readFileSync(file, "utf8"), "listen 8080;\nsize 50m;\nname b;\n");
});

test("write 自动建目录，read 支持分段", async () => {
  const file = join(dir, "sub", "b.txt");
  await tool("write").execute({ path: file, content: "1\n2\n3" });
  assert.equal(await tool("read").execute({ path: file }), "1\n2\n3");
  assert.match(
    String(await tool("read").execute({ path: file, offset: 2, limit: 1 })),
    /^2\n\n（共 3 行，以上是第 2–2 行）/,
  );
});

test("truncate 保留开头和结尾", () => {
  const out = truncate(`${"a".repeat(50)}${"b".repeat(50)}`, 30);
  assert.ok(out.startsWith("a".repeat(10)) && out.endsWith("b".repeat(20)));
  assert.match(out, /省略 70 个字符/);
});
