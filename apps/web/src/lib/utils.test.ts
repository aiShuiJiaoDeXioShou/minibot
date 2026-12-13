import assert from "node:assert/strict";
import { test } from "node:test";
import { cn } from "./utils.ts";

test("字号 token 和颜色 token 同时保留", () => {
  assert.equal(cn("text-body-md", "text-muted-foreground"), "text-body-md text-muted-foreground");
});

test("同一类的后者覆盖前者", () => {
  assert.equal(cn("text-body-md px-2", "text-label-sm px-4"), "text-label-sm px-4");
});
