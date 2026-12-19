import assert from "node:assert/strict";
import { test } from "node:test";
import { detectMime } from "./mime.ts";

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
