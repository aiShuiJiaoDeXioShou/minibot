import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBytes, formatDuration, formatTime } from "./format.ts";

const now = new Date(2026, 11, 14, 10, 30).getTime();

test("今天只显示时分，昨天加「昨天」，更早显示月日，往年带年份", () => {
  assert.equal(formatTime(new Date(2026, 11, 14, 9, 5).getTime(), now), "09:05");
  assert.equal(formatTime(new Date(2026, 11, 13, 22, 14).getTime(), now), "昨天 22:14");
  assert.equal(formatTime(new Date(2026, 11, 1, 18, 0).getTime(), now), "12-01 18:00");
  assert.equal(formatTime(new Date(2025, 11, 19, 18, 0).getTime(), now), "2025-12-19 18:00");
});

test("跨月的昨天也算昨天", () => {
  const firstOfMonth = new Date(2026, 11, 1, 8, 0).getTime();
  assert.equal(formatTime(new Date(2026, 10, 30, 23, 0).getTime(), firstOfMonth), "昨天 23:00");
});

test("耗时按秒、分、小时显示，秒和分补两位", () => {
  assert.equal(formatDuration(200), "1 秒");
  assert.equal(formatDuration(48_000), "48 秒");
  assert.equal(formatDuration(64_000), "1 分 04 秒");
  assert.equal(formatDuration(7_500_000), "2 小时 05 分");
});

test("字节数到 KB 为止", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(3277), "3.2 KB");
});
