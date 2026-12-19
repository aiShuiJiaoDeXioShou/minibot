import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTimezone } from "./timezone.ts";

test("时区名：只认 IANA 时区名，返回规范写法", () => {
  assert.equal(parseTimezone("Asia/Shanghai"), "Asia/Shanghai");
  assert.equal(parseTimezone("asia/shanghai"), "Asia/Shanghai");
  assert.equal(parseTimezone("America/Port-au-Prince"), "America/Port-au-Prince");
  assert.equal(parseTimezone("Etc/GMT+8"), "Etc/GMT+8");
  assert.equal(parseTimezone("UTC"), "UTC");
  for (const bad of ["", "+08:00", "Mars/Phobos", "北京时间", "Asia/Shanghai ", "GMT+8", "../x"])
    assert.equal(parseTimezone(bad), undefined, bad);
});
