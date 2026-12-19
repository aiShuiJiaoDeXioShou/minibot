import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { settings } from "#core/db/schema/index.ts";
import { loadSettings } from "./settings.service.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";

describe("设置", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();

  test("第一次读时生成加入密钥，之后不变", async () => {
    const first = await loadSettings(t.db);
    assert.match(first.joinKey, /^[0-9a-f]{32}$/);
    assert.equal(first.teamMemory, "");
    assert.equal(first.defaultModel, null);
    assert.ok(
      Intl.supportedValuesOf("timeZone").includes(first.defaultTimezone) ||
        first.defaultTimezone === "UTC",
    );

    const second = await loadSettings(t.db);
    assert.equal(second.joinKey, first.joinKey);
    assert.equal((await t.db.select().from(settings)).length, 1);
  });

  test("同时第一次读也只有一行", async () => {
    const rows = await Promise.all(Array.from({ length: 5 }, () => loadSettings(t.db)));
    assert.equal(new Set(rows.map((r) => r.joinKey)).size, 1);
  });
});
