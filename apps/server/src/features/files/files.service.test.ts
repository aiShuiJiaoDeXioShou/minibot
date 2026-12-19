import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { describe, test } from "node:test";
import { files } from "#core/db/schema/index.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { fileRef } from "./files.presenter.ts";
import { createFilesService, FileTooLargeError } from "./files.service.ts";

describe("文件存储", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  const dir = mkdtempSync(join(tmpdir(), "minibot-files-"));

  test("存进去、按 id 流式读出来、删掉", async () => {
    const store = createFilesService({ db: t.db, dir });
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
    const store = createFilesService({ db: t.db, dir });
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
    const store = createFilesService({ db: t.db, dir });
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
