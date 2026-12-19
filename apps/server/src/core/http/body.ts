/**
 * 网页请求体的读取。请求体来自网络，不可信：处理函数第一步读出来，校验之后只用校验过的值。
 */
import type { Context } from "hono";
import { AppError } from "#core/errors.ts";

/**
 * 读 JSON 请求体，要求是一个对象（不是数组）。
 * @throws 不是 JSON，或者不是一个对象时抛 `AppError("invalid", "请求体必须是一个 JSON 对象")`
 */
export async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new AppError("invalid", "请求体必须是一个 JSON 对象");
  return body as Record<string, unknown>;
}
