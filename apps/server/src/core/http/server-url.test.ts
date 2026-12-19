import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveServerUrl } from "./server-url.ts";

const from = (headers: Record<string, string>, configured?: string) =>
  resolveServerUrl(configured, (name) => headers[name]);

test("server 的地址：设了 MINIBOT_URL 就用它，否则按请求头推断", () => {
  assert.equal(from({ host: "192.168.1.10:3000" }), "http://192.168.1.10:3000");
  assert.equal(
    from({ host: "127.0.0.1:3000", "x-forwarded-proto": "https", "x-forwarded-host": "bot.x.com" }),
    "https://bot.x.com",
  );
  // 经过多层代理时取第一个值；只带了 proto 的代理仍然用 Host。
  assert.equal(
    from({ host: "a", "x-forwarded-proto": "https, http", "x-forwarded-host": "bot.x.com, lb" }),
    "https://bot.x.com",
  );
  assert.equal(from({ host: "bot.x.com", "x-forwarded-proto": "https" }), "https://bot.x.com");
  assert.equal(from({ host: "bot.x.com", "x-forwarded-proto": "ftp" }), "http://bot.x.com");
  assert.equal(from({}), "http://localhost");
  assert.equal(
    from(
      { host: "127.0.0.1:3000", "x-forwarded-host": "bot.x.com" },
      "https://minibot.example.com",
    ),
    "https://minibot.example.com",
  );
});
