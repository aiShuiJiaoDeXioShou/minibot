import assert from "node:assert/strict";
import { test } from "node:test";
import type { FileRef } from "@minibot/protocol/api";
import {
  admit,
  attachmentIds,
  canSend,
  fileSize,
  messageProblem,
  middleEllipsis,
  type PendingAttachment,
  pasteName,
  reduceAttachments,
} from "./attachments.ts";

const MB = 1024 * 1024;
const ref = (id: string): FileRef => ({ id, name: id, size: 1, mime: "text/plain" });

test("admit 单个超过 20 MB 的、超过 10 个的不附上，并写明是哪个、为什么", () => {
  const files = [
    { name: "a.log", size: 1 },
    { name: "backup.tar.gz", size: 1.2 * 1024 * MB },
    { name: "b.log", size: 20 * MB },
  ];
  assert.deepEqual(admit(0, files), {
    accepted: [files[0], files[2]],
    notices: ["「backup.tar.gz」有 1.2 GB，超过 20 MB，没有附上。"],
  });
  const many = Array.from({ length: 4 }, (_, i) => ({ name: `f${i}`, size: 1 }));
  assert.deepEqual(admit(8, many), {
    accepted: many.slice(0, 2),
    notices: ["一条消息最多 10 个附件，多出来的 2 个没有附上。"],
  });
  assert.deepEqual(admit(10, many).accepted, []);
  assert.deepEqual(admit(0, []), { accepted: [], notices: [] });
});

test("reduceAttachments 上传中 → 传完 / 没传上 → 重试；移除、清空；不认识的 key 不改", () => {
  let list: PendingAttachment[] = [];
  list = reduceAttachments(list, {
    type: "add",
    items: [
      { key: "1", name: "a.log", size: 10 },
      { key: "2", name: "b.png", size: 20, preview: "blob:x" },
    ],
  });
  assert.deepEqual(
    list.map((i) => i.state),
    ["uploading", "uploading"],
  );
  list = reduceAttachments(list, { type: "progress", key: "1", progress: 42.4 });
  list = reduceAttachments(list, { type: "progress", key: "1", progress: 10 });
  assert.equal(list[0]!.state === "uploading" && list[0]!.progress, 42);
  list = reduceAttachments(list, { type: "done", key: "1", file: ref("f1") });
  list = reduceAttachments(list, { type: "progress", key: "1", progress: 99 });
  assert.deepEqual(list[0], { key: "1", name: "a.log", size: 10, state: "done", file: ref("f1") });
  list = reduceAttachments(list, { type: "failed", key: "2", error: "网络断了" });
  assert.deepEqual(list[1], {
    key: "2",
    name: "b.png",
    size: 20,
    preview: "blob:x",
    state: "failed",
    error: "网络断了",
  });
  // 只有没传上的能重试。
  assert.deepEqual(reduceAttachments(list, { type: "retry", key: "1" }), list);
  list = reduceAttachments(list, { type: "retry", key: "2" });
  assert.equal(list[1]!.state, "uploading");
  assert.deepEqual(reduceAttachments(list, { type: "done", key: "gone", file: ref("x") }), list);
  list = reduceAttachments(list, { type: "remove", key: "2" });
  assert.deepEqual(
    list.map((i) => i.key),
    ["1"],
  );
  assert.deepEqual(reduceAttachments(list, { type: "clear" }), []);
});

const done = (key: string): PendingAttachment => ({
  key,
  name: key,
  size: 1,
  state: "done",
  file: ref(`f${key}`),
});

test("canSend 有文字或附件，而且附件都传完了；attachmentIds 按附上的顺序", () => {
  const uploading: PendingAttachment = {
    key: "u",
    name: "u",
    size: 1,
    state: "uploading",
    progress: 5,
  };
  const failed: PendingAttachment = { key: "x", name: "x", size: 1, state: "failed", error: "e" };
  assert.equal(canSend("", []), false);
  assert.equal(canSend("  ", []), false);
  assert.equal(canSend("hi", []), true);
  assert.equal(canSend("", [done("1")]), true);
  assert.equal(canSend("hi", [done("1"), uploading]), false);
  assert.equal(canSend("hi", [failed]), false);
  assert.equal(canSend("x".repeat(20_001), []), false);
  assert.deepEqual(attachmentIds([done("2"), done("1")]), ["f2", "f1"]);
});

test("messageProblem 按发消息的 schema 给出 server 的原文", () => {
  assert.equal(messageProblem("", []), "请填写消息");
  assert.equal(messageProblem("", [done("1")]), undefined);
  assert.equal(messageProblem(` ${"x".repeat(20_000)} `, []), undefined);
  assert.equal(messageProblem("x".repeat(20_001), [done("1")]), "消息不能超过 20000 个字符");
});

test("fileSize、pasteName、middleEllipsis", () => {
  assert.equal(fileSize(512), "512 B");
  assert.equal(fileSize(48 * 1024), "48 KB");
  assert.equal(fileSize(1.25 * MB), "1.3 MB");
  assert.equal(pasteName(new Date(2026, 11, 18, 10, 2), "image/png"), "paste-1002.png");
  assert.equal(pasteName(new Date(2026, 11, 18, 9, 5), "image/jpeg"), "paste-0905.jpg");
  assert.equal(middleEllipsis("short.log", 20), "short.log");
  const cut = middleEllipsis("a-very-long-file-name-for-testing.tar.gz", 20);
  assert.equal([...cut].length, 20);
  assert.ok(cut.endsWith(".gz") && cut.includes("…") && cut.startsWith("a-very"));
  assert.equal([...middleEllipsis("长".repeat(40), 10)].length, 10);
});
