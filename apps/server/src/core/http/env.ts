/**
 * 网页接口的处理函数共用的上下文：每个请求上挂着的当前成员和登录会话（`ApiEnv`），以及取当前成员的写法。
 * 这两个值由 `app.ts` 里按 cookie 认登录会话的那一层填进去，处理函数只读。
 */
import type { Member } from "@minibot/protocol/api";
import type { Context } from "hono";
import { AppError } from "#core/errors.ts";

/**
 * 接口处理函数里能用 `c.get` 取到的值。`member` 是当前登录的成员，`sessionId` 是这次请求所属登录会话的标识
 * （`events.publishTo` 用它只发给这个登录会话的网页）；不用登录的接口里没登录时两个都是 `undefined`。
 */
export type ApiEnv = { Variables: { member: Member | undefined; sessionId: string | undefined } };

/** 接口处理函数的上下文。 */
export type ApiContext = Context<ApiEnv>;

/**
 * 当前登录的成员。要登录的接口里一定有；写成函数是为了不用在每个处理函数里判断 `undefined`。
 * @throws 没登录时抛 `AppError("unauthenticated", "请先登录")`（只会发生在不用登录的接口里）
 */
export function currentMember(c: ApiContext): Member {
  const member = c.get("member");
  if (!member) throw new AppError("unauthenticated", "请先登录");
  return member;
}
