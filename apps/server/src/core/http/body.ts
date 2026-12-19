/**
 * 网页请求体的读取和校验。请求体来自网络，不可信：routes 的处理函数第一步用 `parseBody` 读出来，
 * 用 `@minibot/protocol/api` 里对应的 zod schema 校验，之后只用校验过的值。
 *
 * 不通过时报 schema 里写的中文原因：按 schema 里字段的先后，第一个不合格的字段的第一条原因。
 * 所以 schema 里字段的先后就是报错的先后，写 schema 时按原来逐个检查字段的顺序排。
 */
import type { Context } from "hono";
import type { z } from "zod";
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

/**
 * 读 JSON 请求体并用 schema 校验。
 * @param schema `@minibot/protocol/api` 里的请求体 schema，如 `updateBotBodySchema`
 * @returns schema 解析出的值：没列出的字段已经去掉，文字字段按 schema 的写法去掉了首尾空白
 * @throws 同 `jsonBody`；不符合 schema 时抛 `AppError("invalid", 原因)`，原因见本文件开头
 */
export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  const result = schema.safeParse(await jsonBody(c));
  if (result.success) return result.data;
  // 校验失败时 zod 至少给一条问题，后面的默认原因只是让类型完整。
  throw new AppError("invalid", result.error.issues[0]?.message ?? "请求体不合法");
}
