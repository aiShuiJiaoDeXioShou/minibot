/**
 * 浏览器发给 server 的 HTTP 请求都从这里走。接口用 `@minibot/protocol/api` 里 `Api` 的键指定（「方法 路径」），
 * 路径参数、请求体、查询参数和响应体的类型都由这个键推出来：路径或字段写错时类型检查会报错。
 * 这个文件不依赖 React，也不引用 `src` 里别的目录，`node --test` 可以直接跑。
 */
import type { Api, ApiResponse } from "@minibot/protocol/api";

type PathOf<K> = K extends `${string} ${infer Path}` ? Path : never;

type ParamNames<Path> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<`/${Rest}`>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

type ParamsOf<K> = [ParamNames<PathOf<K>>] extends [never]
  ? unknown
  : { params: Record<ParamNames<PathOf<K>>, string> };

type BodyOf<K extends keyof Api> = Api[K] extends { body: infer Body } ? { body: Body } : unknown;

type QueryOf<K extends keyof Api> = Api[K] extends { query: infer Query }
  ? { query?: Query }
  : unknown;

/**
 * 调一个接口时要给的东西：路径里有 `:xxx` 的给 `params`，带请求体的给 `body`，有查询参数的可以给 `query`。
 * 三样都没有的接口不用传。
 */
type ApiRequest<K extends keyof Api> = ParamsOf<K> & BodyOf<K> & QueryOf<K>;

type ApiArgs<K extends keyof Api> =
  Record<never, never> extends ApiRequest<K> ? [request?: ApiRequest<K>] : [request: ApiRequest<K>];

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

// 调用方的类型已经保证了 `request` 里有什么，这里按最宽的样子读。
type LooseRequest = {
  params?: Record<string, string>;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
};

function buildUrl(path: string, request: LooseRequest): string {
  const url = path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = request.params?.[name];
    if (value === undefined) throw new Error(`缺少路径参数 ${name}`);
    return encodeURIComponent(value);
  });
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(request.query ?? {}))
    if (value !== undefined) search.set(name, String(value));
  return search.size > 0 ? `${url}?${search}` : url;
}

async function failure(res: Response): Promise<ApiFailure> {
  // 出错的响应体按约定是 `{ error }`；反向代理自己返回的错误页不是 JSON，这时只报状态码。
  const body: unknown = await res.json().catch(() => undefined);
  const reason =
    typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : `请求失败（${res.status}）`;
  return new ApiFailure(res.status, reason);
}

/**
 * 调 server 的一个接口。
 * @param key `Api` 里的键，如 `"PATCH /api/bots/:id"`
 * @param request 路径参数、请求体、查询参数，见 `ApiRequest`
 * @returns 成功时的响应体
 * @throws 状态码不是 2xx、或者请求没发出去时抛 `ApiFailure`
 */
export async function api<K extends keyof Api>(
  key: K,
  ...[request]: ApiArgs<K>
): Promise<ApiResponse<K>> {
  const [method, path] = key.split(" ") as [string, string];
  const loose: LooseRequest = request ?? {};
  const init: RequestInit = { method };
  if (loose.body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(loose.body);
  }
  let res: Response;
  try {
    res = await fetch(buildUrl(path, loose), init);
  } catch {
    throw new ApiFailure(0, "连不上 server。确认它在运行、网络是通的，然后重试。");
  }
  if (!res.ok) throw await failure(res);
  return (await res.json()) as ApiResponse<K>;
}
