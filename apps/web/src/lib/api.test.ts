import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { api } from "./api.ts";
import { ApiFailure, errorText, isUnauthorized } from "./errors.ts";

type Call = {
  url: string;
  method?: string | undefined;
  body?: string | undefined;
  contentType?: string | undefined;
};

function mockFetch(t: TestContext, respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const call: Call = {
      url,
      method: init?.method,
      body: init?.body as string | undefined,
      contentType: (init?.headers as Record<string, string> | undefined)?.["content-type"],
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

test("api 按键里的方法和路径发请求，返回响应体", async (t) => {
  const calls = mockFetch(t, () => Response.json({ state: "setup" }));
  assert.deepEqual(await api("GET /api/session"), { state: "setup" });
  assert.deepEqual(calls, [
    { url: "/api/session", method: "GET", body: undefined, contentType: undefined },
  ]);
});

test("api 把路径参数填进路径并转义，请求体按 JSON 发", async (t) => {
  const calls = mockFetch(t, () => Response.json({ id: "b 1" }));
  await api("PATCH /api/bots/:id", { params: { id: "b 1/x" }, body: { name: "备份助手" } });
  assert.deepEqual(calls, [
    {
      url: "/api/bots/b%201%2Fx",
      method: "PATCH",
      body: JSON.stringify({ name: "备份助手" }),
      contentType: "application/json",
    },
  ]);
});

test("api 把查询参数拼到地址后面，没有值的不带", async (t) => {
  const calls = mockFetch(t, () => Response.json({ messages: [], hasMore: false }));
  await api("GET /api/chats/:id/messages", {
    params: { id: "c1" },
    query: { before: "m9", limit: undefined },
  });
  await api("GET /api/chats/:id/messages", { params: { id: "c1" } });
  assert.deepEqual(
    calls.map((c) => c.url),
    ["/api/chats/c1/messages?before=m9", "/api/chats/c1/messages"],
  );
});

test("出错时抛 ApiFailure，带状态码和 server 给的原因", async (t) => {
  mockFetch(t, ({ url }) => {
    if (url === "/api/login") return Response.json({ error: "邮箱或密码不对" }, { status: 401 });
    if (url === "/api/members") return new Response("<html>Bad Gateway</html>", { status: 502 });
    throw new TypeError("fetch failed");
  });
  const wrong = await api("POST /api/login", { body: { email: "a@b.c", password: "x" } }).catch(
    (e: unknown) => e,
  );
  assert.ok(wrong instanceof ApiFailure);
  assert.equal(wrong.status, 401);
  assert.equal(wrong.message, "邮箱或密码不对");
  assert.equal(isUnauthorized(wrong), true);
  assert.equal(errorText(wrong), "邮箱或密码不对");

  const proxy = await api("GET /api/members").catch((e: unknown) => e);
  assert.ok(proxy instanceof ApiFailure);
  assert.equal(proxy.status, 502);
  assert.equal(proxy.message, "请求失败（502）");
  assert.equal(isUnauthorized(proxy), false);

  const offline = await api("GET /api/bots").catch((e: unknown) => e);
  assert.ok(offline instanceof ApiFailure);
  assert.equal(offline.status, 0);
  assert.match(offline.message, /连不上 server/);
});

test("errorText 对不是 Error 的值给一句通用的话", () => {
  assert.equal(errorText("x"), "出错了，请重试");
});
