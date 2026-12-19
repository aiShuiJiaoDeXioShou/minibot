/**
 * 网页接口出错时的统一处理（挂在 Hono 的 `onError` 上）：处理函数和它调用的 service 不自己拼错误响应，抛出来由这里转成
 * `{ "error": "原因" }` 和状态码。
 * 业务错误是 `AppError`，按它的种类换状态码。
 */
import type { ApiError } from "@minibot/protocol/api";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError, type AppErrorKind } from "#core/errors.ts";

// `AppError` 的种类在网页接口里对应的状态码（docs/architecture.md 第 2 节「错误」）。
const STATUS: Record<AppErrorKind, ContentfulStatusCode> = {
  invalid: 400,
  unauthenticated: 401,
  "not-found": 404,
  conflict: 409,
  gone: 410,
  "too-large": 413,
  "too-many": 429,
};

/**
 * 把接口里抛出的错误转成响应：`AppError` 按种类返回状态码和 `{ "error": 原因 }`；
 * 其他异常是程序的问题，打印出来并返回 500「server 出错了，请看 server 的日志」，不把内部信息给调用方。
 */
export function handleError(error: Error, c: Context): Response {
  if (error instanceof AppError)
    return c.json({ error: error.message } satisfies ApiError, STATUS[error.kind]);
  console.error(error);
  return c.json({ error: "server 出错了，请看 server 的日志" } satisfies ApiError, 500);
}
