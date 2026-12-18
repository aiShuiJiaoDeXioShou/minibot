/**
 * 各个接口文件共用的写法：依赖怎么拿、出错怎么返回、请求体怎么校验、登录的成员从哪取、会话 cookie 怎么写。
 * 新加接口时照 `session.ts`、`bots.ts` 的样子写，用到的零件都从这里拿。
 *
 * - 接口要用的东西（数据库、hub、模型、往网页发事件……）都在 `ApiDeps` 这一个对象里：`main.ts` 建一次，传给 `createApi`，
 *   它再原样传给每个资源的函数，各自解构出要用的那几项。要加一项依赖：在 `ApiDeps` 里加一个字段并写清楚是什么，
 *   在 `main.ts` 和 `testing.ts` 的 `testDeps` 里各填一处。接口文件不自己建连接、不读环境变量。
 * - 出错一律 `throw new HttpError(状态码, "一句中文原因")`，由 `createApi` 里的 `onError` 统一转成
 *   `{ "error": "原因" }`。处理函数里不自己拼错误响应。
 * - 请求体来自网络，不可信：处理函数的第一步用 `jsonBody` 读出来，再用 `text` 这样的函数逐个取字段，
 *   拼成 `@minibot/protocol/api` 里对应的请求体类型，之后只用这个校验过的值。
 * - 响应体用 `satisfies` 标上 `@minibot/protocol/api` 里的类型，字段和约定对不上时类型检查会报错。
 */
import type { Member } from "@minibot/protocol/api";
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { SESSION_COOKIE, SESSION_TTL } from "../auth.ts";
import type { Connections } from "../connections.ts";
import type { Db } from "../db.ts";
import type { Events } from "../events.ts";
import type { FileStore } from "../files.ts";
import type { Hub, RunningJob } from "../hub.ts";
import type { JoinKey } from "../join-key.ts";
import { type Models, modelProblem } from "../llm.ts";
import type { Persist } from "../persist.ts";
import type { Routines } from "../routines.ts";
import type { Runs } from "../runs.ts";

/** 接口用到的全部依赖，`createApi` 和 `api/` 下每个资源的函数都收它。 */
export type ApiDeps = {
  /** 数据库。 */
  db: Db;
  /** runner 的连接和执行中的任务：机器是否在线、Bot 是否在执行、停任务、断开机器。 */
  hub: Hub;
  /** pi 的模型运行时：列 provider、接入和退出、判断一个 `provider/id` 现在能不能选，都经 `llm.ts` 里的函数用它。 */
  models: Models;
  /** 往网页发事件（`/ws`）。数据改动成功之后调用 `events.publish`。 */
  events: Events;
  /** runner 上报内容的落库队列。移除机器前要等它排空（`persist.settled()`）。 */
  persist: Persist;
  /** 消息和任务：发消息并唤醒 Bot、取消息、停止任务。删 Bot、移除机器前等它把被停掉的任务存完（`runs.settled()`）。 */
  runs: Runs;
  /** 例行任务：给接口用的列出、启用停用、删除、触发，webhook 的入口，团队默认时区改了之后重排定时。 */
  routines: Routines;
  /** 连接（MCP，D5）：列出、成员填凭证、删 Bot 之后断开它的连接。 */
  connections: Connections;
  /** 成果和附件的文件存储（`files.ts`）：存、取、删。 */
  files: FileStore;
  /** 实际生效的加入密钥和更换它：环境变量 `MINIBOT_JOIN_KEY` 盖过数据库里的那一把时，生效的是环境变量的值，不能更换。 */
  joinKey: JoinKey;
  /** 环境变量 `MINIBOT_URL` 的值（已去掉结尾的 `/`）：机器和外部系统访问 server 用的地址。没设时是 `undefined`，按请求推断。 */
  serverUrl: string | undefined;
};

/**
 * 接口处理函数里能用 `c.get` 取到的值。`member` 是当前登录的成员，`sessionId` 是这次请求所属登录会话的标识
 * （`events.publishTo` 用它只发给这个登录会话的网页）；不用登录的接口里没登录时两个都是 `undefined`。
 */
export type ApiEnv = { Variables: { member: Member | undefined; sessionId: string | undefined } };

/** 接口处理函数的上下文。 */
export type ApiContext = Context<ApiEnv>;

/** 要返回给调用方的错误：`status` 是状态码，`message` 是可以直接显示给用户的中文原因。 */
export class HttpError extends Error {
  status: ContentfulStatusCode;
  constructor(status: ContentfulStatusCode, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * 任务令牌的 HTTP 接口（`/api/runner/…`，runner 调用）认出是哪个任务：请求头 `Authorization: Bearer <任务令牌>`，
 * 和 `/api/stream` 同一套。这些路径在 `index.ts` 里不要求登录。
 * @returns 执行中的那个任务：哪台机器上、哪个 Bot 的
 * @throws 没带令牌、令牌无效或任务已结束时抛 401，原因是给模型看的
 */
export function runnerJob(c: ApiContext, hub: Hub): RunningJob {
  const token = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
  const job = token ? hub.jobByToken(token) : undefined;
  if (!job) throw new HttpError(401, "任务令牌无效或任务已结束");
  return job;
}

/**
 * 当前登录的成员。要登录的接口里一定有；写成函数是为了不用在每个处理函数里判断 `undefined`。
 * @throws 没登录时抛 401（只会发生在不用登录的接口里）
 */
export function currentMember(c: ApiContext): Member {
  const member = c.get("member");
  if (!member) throw new HttpError(401, "请先登录");
  return member;
}

/**
 * 读 JSON 请求体。
 * @throws 不是 JSON，或者不是一个对象时抛 400
 */
export async function jsonBody(c: ApiContext): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new HttpError(400, "请求体必须是一个 JSON 对象");
  return body as Record<string, unknown>;
}

/**
 * 从请求体里取一个必填的文字字段。
 * @param label 出错时提示里用的中文名，如「名称」
 * @param limits `max` 是最多几个字符；`min` 是最少几个，默认 1，写 0 表示可以是空字符串（但字段本身还是要有）；
 *   `trim` 为 `false` 时不去掉首尾空白（密码、Markdown 全文）
 * @returns 去掉首尾空白后的值
 * @throws 不是字符串、太短、太长时抛 400，原因里带 `label`
 */
export function text(
  body: Record<string, unknown>,
  key: string,
  label: string,
  limits: { max: number; min?: number; trim?: boolean },
): string {
  const raw = body[key];
  if (typeof raw !== "string") throw new HttpError(400, `请填写${label}`);
  const value = limits.trim === false ? raw : raw.trim();
  const min = limits.min ?? 1;
  if (value.length === 0 && min > 0) throw new HttpError(400, `请填写${label}`);
  if (value.length < min) throw new HttpError(400, `${label}至少 ${min} 个字符`);
  if (value.length > limits.max) throw new HttpError(400, `${label}不能超过 ${limits.max} 个字符`);
  return value;
}

/**
 * 校验一个模型的写法（`provider/id`）并确认它现在能选：server 上有这个模型，而且它的 provider 已经接入（PRD M-3）。
 * @param raw 请求体里的原值
 * @returns 原样的 `provider/id`
 * @throws 不是字符串、server 上没有这个模型、它的 provider 没有接入时抛 400，原因里写明是哪一种
 */
export async function modelRef(models: Models, raw: unknown): Promise<string> {
  if (typeof raw !== "string" || raw.length > 200 || !raw.includes("/"))
    throw new HttpError(400, "模型要写成 provider/id 的形式");
  const problem = await modelProblem(models, raw);
  if (problem) throw new HttpError(400, problem);
  return raw;
}

/**
 * 数据库拒绝了这次写入时，PostgreSQL 给的错误码（如 `23505` 是违反唯一约束，`23503` 是外键指向的行不存在）。
 * Drizzle 会把驱动的错误包一层放在 `cause` 里，所以顺着 `cause` 找。
 * @returns 不是数据库报的错时返回 `undefined`
 */
export function pgErrorCode(error: unknown): string | undefined {
  for (let e = error; typeof e === "object" && e !== null; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return undefined;
}

/**
 * server 对外的地址，不带结尾的 `/`：加机器的命令、webhook 链接都用它拼。
 * 设了 `MINIBOT_URL`（`configured`）就用它；没设时按这次请求推断：有反向代理带来的 `X-Forwarded-Proto`、
 * `X-Forwarded-Host` 时用它们（经过多层代理时取第一个值），否则是 `http` 加请求的 `Host`。
 * 推断出来的是「发这次请求的浏览器访问 server 用的地址」：浏览器和 server 在同一台机器上时会是 `localhost`，
 * 别的机器用不了，这种情况要设 `MINIBOT_URL`。
 * @param configured `ApiDeps.serverUrl`
 * @param header 按名字取这次请求的请求头，如 `(name) => c.req.header(name)`
 */
export function resolveServerUrl(
  configured: string | undefined,
  header: (name: string) => string | undefined,
): string {
  if (configured) return configured;
  const first = (name: string) => header(name)?.split(",")[0]?.trim() || undefined;
  const proto = first("x-forwarded-proto") === "https" ? "https" : "http";
  const host = first("x-forwarded-host") ?? first("host") ?? "localhost";
  return `${proto}://${host}`;
}

/**
 * 把登录会话的随机串写进 cookie：HttpOnly（页面脚本读不到）、SameSite=Lax（别的网站发起的 POST 不带它）。
 * 经 HTTPS 访问时加 Secure；server 自己只提供 HTTP，是不是 HTTPS 看反向代理带来的 `X-Forwarded-Proto`。
 */
export function setSessionCookie(c: ApiContext, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL / 1000,
    secure: c.req.header("x-forwarded-proto") === "https",
  });
}

/** 让浏览器删掉会话 cookie。 */
export function clearSessionCookie(c: ApiContext): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}
