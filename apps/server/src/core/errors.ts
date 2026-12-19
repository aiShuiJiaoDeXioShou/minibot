/**
 * server 的业务错误。只带种类和给人看的原因，不带 HTTP 状态码：server 有两种入口，网页的 HTTP 接口和 Bot 的工具调用，
 * 同一个错误在两边的表达不同。网页接口由 `core/http/errors.ts` 的 `handleError` 按种类转成状态码；
 * 工具的处理函数把原因写进失败的结果，交给模型。
 */

/**
 * 错误的种类，和网页接口返回的状态码一一对应：
 * `invalid` 400（请求或参数不合法）、`unauthenticated` 401（没登录，或者凭证不对）、`not-found` 404（要找的东西不存在）、
 * `conflict` 409（和现在的状态冲突，比如重名、正在执行）、`gone` 410（链接已经用过或者过期了）、`too-large` 413（超过大小上限）、
 * `too-many` 429（超过次数上限，比如一次任务交付的文件太多）。
 */
export type AppErrorKind =
  | "invalid"
  | "unauthenticated"
  | "not-found"
  | "conflict"
  | "gone"
  | "too-large"
  | "too-many";

/**
 * 业务规则不允许这次操作。`message` 是可以直接显示给用户（或交给模型）的一句中文原因。
 * 抛它的是 service 和 repository（数据库的错误码在 repository 里换成它），routes 和工具的处理函数不接住，交给统一的出错处理。
 */
export class AppError extends Error {
  readonly kind: AppErrorKind;

  constructor(kind: AppErrorKind, message: string) {
    super(message);
    this.name = "AppError";
    this.kind = kind;
  }
}
