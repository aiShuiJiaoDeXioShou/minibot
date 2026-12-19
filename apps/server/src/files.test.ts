import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { describe, test } from "node:test";
import { createFileStore, detectMime, FileTooLargeError, filePreview, fileRef } from "./files.ts";
import { files } from "#core/db/schema/index.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";

test("detectMime 按开头的字节和文件名判断，不看声明的类型", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(detectMime("a.txt", png, true), "image/png");
  assert.equal(detectMime("a.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0]), true), "image/jpeg");
  assert.equal(detectMime("a", Buffer.from("GIF89a..."), true), "image/gif");
  assert.equal(detectMime("a", Buffer.from("RIFF\0\0\0\0WEBPVP8 "), true), "image/webp");
  assert.equal(detectMime("a.gz", Buffer.from([0x1f, 0x8b, 8]), true), "application/gzip");
  assert.equal(detectMime("报告.md", Buffer.from("# 巡检"), true), "text/markdown");
  assert.equal(detectMime("a.log", Buffer.from("ok"), true), "text/plain");
  assert.equal(detectMime("noext", Buffer.from("ok"), true), "text/plain");
  assert.equal(detectMime("a.svg", Buffer.from("<svg/>"), true), "image/svg+xml");
  assert.equal(detectMime("a.png", Buffer.from("<html>"), true), "text/plain");
  assert.equal(detectMime("a.bin", Buffer.from([1, 0, 2]), true), "application/octet-stream");
  assert.equal(
    detectMime("a.txt", Buffer.from([0xff, 0xfe, 0x41]), true),
    "application/octet-stream",
  );
  // 截断处落在一个汉字中间不算出错，整个文件以这种方式结尾才算
  const cut = Buffer.from("巡检").subarray(0, 4);
  assert.equal(detectMime("a.txt", cut, false), "text/plain");
  assert.equal(detectMime("a.txt", cut, true), "application/octet-stream");
});

test("filePreview 按存下的类型和大小决定怎么打开；HTML 可预览，SVG 不预览", () => {
  assert.equal(filePreview("image/png", 10), "image");
  assert.equal(filePreview("image/svg+xml", 10), undefined);
  assert.equal(filePreview("text/html", 10), "html");
  assert.equal(filePreview("text/html", 2 * 1024 * 1024), undefined);
  assert.equal(filePreview("application/pdf", 10), "pdf");
  assert.equal(filePreview("text/markdown", 10), "markdown");
  assert.equal(filePreview("text/plain", 10), "text");
  assert.equal(filePreview("application/json", 10), "text");
  assert.equal(filePreview("text/plain", 2 * 1024 * 1024), undefined);
  assert.equal(filePreview("application/gzip", 10), undefined);
});

describe("文件存储", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  const dir = mkdtempSync(join(tmpdir(), "minibot-files-"));

  test("存进去、按 id 流式读出来、删掉", async () => {
    const store = createFileStore(t.db, dir);
    const row = await store.save({
      name: "../报告.md",
      body: new TextEncoder().encode("# 巡检\n"),
      max: 100,
    });
    assert.equal(row.size, 9);
    assert.equal(fileRef(row).preview, "markdown");
    const opened = await store.open(row.id);
    assert.ok(opened);
    assert.equal(await text(opened.stream()), "# 巡检\n");
    // 文件名不拼进磁盘路径
    assert.deepEqual(await readdir(join(dir, row.id.slice(0, 2))), [row.id]);
    assert.equal(await store.remove(row.id), true);
    assert.equal(await store.open(row.id), undefined);
    assert.equal(await store.remove(row.id), false);
  });

  test("网页的流也能存；超过上限时抛错，什么都不留下", async () => {
    const store = createFileStore(t.db, dir);
    const stream = new Blob(["a".repeat(50)]).stream();
    const row = await store.save({ name: "a.txt", body: stream, max: 50 });
    assert.equal(row.size, 50);
    const before = (await t.db.select().from(files)).length;
    await assert.rejects(
      store.save({
        name: "b.txt",
        body: new Blob(["a".repeat(51)]).stream(),
        max: 50,
      }),
      FileTooLargeError,
    );
    assert.equal((await t.db.select().from(files)).length, before);
    assert.deepEqual(await readdir(join(dir, "tmp")), []);
  });

  test("sweepOrphans 只删足够旧、没有被引用的文件", async () => {
    const store = createFileStore(t.db, dir);
    const row = await store.save({
      name: "x",
      body: new Uint8Array(1),
      max: 10,
    });
    assert.equal(await store.sweepOrphans(new Date(Date.now() - 3600_000)), 0);
    assert.ok(await store.open(row.id));
    assert.ok((await store.sweepOrphans(new Date(Date.now() + 1000))) >= 1);
    assert.equal(await store.open(row.id), undefined);
  });
});
