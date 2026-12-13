import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const version = (pkg: string) =>
  JSON.parse(readFileSync(new URL(`../../${pkg}/package.json`, import.meta.url), "utf8")).version;

// runner 向 server 报告的版本号取自它自己的 package.json，发布出去的版本号是 cli 的。发版时两处要一起改。
test("runner 的版本号和发布包一致", () => {
  assert.equal(version("runner"), version("cli"));
});
