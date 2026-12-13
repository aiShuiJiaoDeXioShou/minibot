import assert from "node:assert/strict";
import { test } from "node:test";
import { api } from "./api.ts";

test("api 加上 /api 前缀，非 2xx 时抛出 server 返回的文本", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    if (url === "/api/ok") return Response.json({ ok: true });
    if (url === "/api/bad") return new Response("机器离线", { status: 409 });
    return new Response(null, { status: 500 });
  });
  assert.deepEqual(await api("/ok"), { ok: true });
  await assert.rejects(api("/bad"), { message: "机器离线" });
  await assert.rejects(api("/empty"), { message: "请求失败（500）" });
  assert.deepEqual(urls, ["/api/ok", "/api/bad", "/api/empty"]);
});
