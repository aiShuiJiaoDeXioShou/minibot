/** 浏览器发给 server 的 HTTP 请求都从这里走：统一加 `/api` 前缀，统一处理出错的响应。 */

/**
 * 请求 server 的 JSON 接口。
 * @param path `/api` 之后的路径，以 `/` 开头
 * @param init 传给 `fetch` 的选项
 * @returns 响应体解析出的 JSON
 * @throws 状态码不是 2xx 时抛出 Error，`message` 是 server 返回的文本；没有文本时是状态码
 */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) throw new Error((await res.text()) || `请求失败（${res.status}）`);
  return res.json() as Promise<T>;
}
