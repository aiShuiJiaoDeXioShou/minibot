/**
 * 只给测试用：像浏览器一样调接口的小客户端，记住 server 设置的 cookie 并在后面的请求里带上。正式代码不引用。
 */

/** `testClient` 一次调用的结果。`body` 是响应的 JSON，不是 JSON 时是 `undefined`。 */
export type TestResponse<T> = { status: number; body: T; setCookie: string[] };

/**
 * 包一层 Hono 应用，像浏览器一样记住 server 设置的 cookie 并在后面的请求里带上，用来测登录之后的接口。
 * 每调用一次 `testClient` 得到一个独立的「浏览器」。
 * @param app 有 `request` 方法的 Hono 应用，如 `(await testDeps(db)).http`
 * @returns `get`、`post`、`put`、`patch`、`delete` 五个方法；类型参数是响应体的类型，不做运行时检查
 */
export function testClient(app: {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>;
}) {
  const jar = new Map<string, string>();
  async function call<T>(method: string, path: string, body?: unknown): Promise<TestResponse<T>> {
    const headers: Record<string, string> = {};
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await app.request(path, {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
    });
    const setCookie = res.headers.getSetCookie();
    for (const line of setCookie) {
      const [pair] = line.split(";");
      const at = pair!.indexOf("=");
      const [key, value] = [pair!.slice(0, at), pair!.slice(at + 1)];
      if (value === "" || /max-age=0/i.test(line)) jar.delete(key);
      else jar.set(key, value);
    }
    const parsed = (await res.json().catch(() => undefined)) as T;
    return { status: res.status, body: parsed, setCookie };
  }
  return {
    get: <T = unknown>(path: string) => call<T>("GET", path),
    post: <T = unknown>(path: string, body?: unknown) => call<T>("POST", path, body),
    put: <T = unknown>(path: string, body?: unknown) => call<T>("PUT", path, body),
    patch: <T = unknown>(path: string, body?: unknown) => call<T>("PATCH", path, body),
    delete: <T = unknown>(path: string) => call<T>("DELETE", path),
  };
}
