import assert from "node:assert/strict";
import { test } from "node:test";
import { commonTimezones, filterTimezones } from "./timezones.ts";

test("commonTimezones：团队的、浏览器的、Asia/Shanghai、UTC，去重", () => {
  assert.deepEqual(commonTimezones("Europe/Berlin", "America/New_York"), [
    "Europe/Berlin",
    "America/New_York",
    "Asia/Shanghai",
    "UTC",
  ]);
  assert.deepEqual(commonTimezones("Asia/Shanghai", "Asia/Shanghai"), ["Asia/Shanghai", "UTC"]);
  assert.deepEqual(commonTimezones("UTC"), ["UTC", "Asia/Shanghai"]);
});

test("filterTimezones：常用的在前，其余不重复；不分大小写，空格当下划线", () => {
  const all = ["America/New_York", "Asia/Shanghai", "Asia/Tokyo", "Europe/Berlin", "UTC"];
  const common = ["Asia/Shanghai", "UTC"];
  assert.deepEqual(filterTimezones(all, common, ""), {
    common: ["Asia/Shanghai", "UTC"],
    rest: ["America/New_York", "Asia/Tokyo", "Europe/Berlin"],
  });
  assert.deepEqual(filterTimezones(all, common, "  asia "), {
    common: ["Asia/Shanghai"],
    rest: ["Asia/Tokyo"],
  });
  assert.deepEqual(filterTimezones(all, common, "new york"), {
    common: [],
    rest: ["America/New_York"],
  });
  assert.deepEqual(filterTimezones(all, common, "火星"), { common: [], rest: [] });
});
