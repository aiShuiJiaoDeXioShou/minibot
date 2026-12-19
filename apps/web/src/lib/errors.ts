/**
 * 请求失败时的错误和给人看的原因：`api()`、上传附件失败时抛 `ApiFailure`，界面用 `errorText` 取出可以直接显示的那句话。
 * 只有纯函数和错误类型，不发请求，界面和组件都可以引用。
 */

/**
 * 请求没有成功。`message` 是可以直接显示给用户的中文原因：server 返回了 `{ error }` 时就是那一句。
 * `status` 是 HTTP 状态码；请求根本没发到 server（断网、server 没在运行）时是 0。
 */
export class ApiFailure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiFailure";
    this.status = status;
  }
}

/** 这个错误是不是「没登录」（401）。登录页上密码不对也是 401，调用方按自己所在的位置区分。 */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiFailure && error.status === 401;
}

/** 取出可以显示给用户的原因。不是 `Error` 的值（不应该出现）显示成一句通用的话。 */
export function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "出错了，请重试";
}
