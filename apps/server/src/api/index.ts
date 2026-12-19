/**
 * 网页用的 HTTP 接口的总装：鉴权、统一的出错响应，再把 `api/` 下每类资源的路由挂上。
 * 接口的路径、请求体和响应体以 `@minibot/protocol/api` 里的 `Api` 为准。
 * 例行任务的 webhook 入口 `/hook/:token` 也挂在这里（不在 `/api` 下，不用登录），出错时同样返回 `{ "error": "原因" }`。
 * 登录过的请求顺带把推断出的 server 地址告诉 `routines`（`noteServerUrl`）：Bot 建 webhook 时没有请求可以推断，用的是它。
 *
 * 加一类资源：在 `api/` 下新建一个文件，导出一个收 `ApiDeps`、返回 `Hono<ApiEnv>` 的函数（照 `chats.ts`），
 * 然后在 `createApi` 里的 `resources` 加一项。新接口默认要登录，不用另外声明；`/api/runner/` 下的是 runner 用任务令牌调的，不要求登录，
 * 处理函数第一步用 `runnerJob` 认任务。
 */
import { Hono } from "hono";
import { findSession } from "../auth.ts";
import { botsApi } from "./bots.ts";
import { chatsApi } from "./chats.ts";
import { connectionsApi } from "./connections.ts";
import { deliverablesApi } from "./deliverables.ts";
import { filesApi } from "./files.ts";
import type { ApiDeps } from "./http.ts";
import type { ApiEnv } from "#core/http/env.ts";
import { AppError } from "#core/errors.ts";
import { handleError } from "#core/http/errors.ts";
import { resolveServerUrl } from "#core/http/server-url.ts";
import { setSessionCookie } from "#core/http/cookie.ts";
import { invitesApi } from "./invites.ts";
import { machinesApi } from "./machines.ts";
import { membersApi } from "./members.ts";
import { messagesApi } from "./messages.ts";
import { overviewApi } from "./overview.ts";
import { passwordApi } from "./password.ts";
import { memoryApi } from "./memory.ts";
import { providersApi } from "./providers.ts";
import { readsApi } from "./reads.ts";
import { hooksApi, routinesApi } from "./routines.ts";
import { sessionApi } from "./session.ts";
import { settingsApi } from "./settings.ts";
import { skillsApi } from "./skills.ts";
import { uploadsApi } from "./uploads.ts";

// 不用登录就能调的接口，只有这几个；其余的 /api/* 没登录一律 401。
const PUBLIC: [method: string, path: RegExp][] = [
  ["GET", /^\/api\/health$/],
  // 模型转发给 runner 用，它自己用任务令牌鉴权（`core/llm/llm.ts`）。
  ["POST", /^\/api\/stream$/],
  // runner 交付成果、上传和取用技能、下载附件，用任务令牌鉴权（`core/http/runner-job.ts` 的 `runnerJob`）。
  ["GET", /^\/api\/runner\//],
  ["POST", /^\/api\/runner\//],
  ["GET", /^\/api\/session$/],
  ["POST", /^\/api\/(setup|login|logout)$/],
  ["GET", /^\/api\/invites\/[^/]+$/],
  ["POST", /^\/api\/invites\/[^/]+\/accept$/],
  ["GET", /^\/api\/resets\/[^/]+$/],
  ["POST", /^\/api\/resets\/[^/]+\/accept$/],
];

/**
 * 创建 `/api/*` 的全部路由（路径里已经带 `/api`）。可以直接 `app.request("/api/…")` 测试，
 * 也可以用 `app.route("/", createApi(deps))` 挂到 server 的应用上。
 * @param deps 接口用到的全部依赖，原样传给每类资源
 *
 * 出错的响应都是 `{ "error": "原因" }`，由 `core/http/errors.ts` 的 `handleError` 统一转换：处理函数抛的 `AppError`、`HttpError`
 * 按种类或状态码返回；其他异常是程序的问题，打印出来并返回 500，不把内部信息给调用方。没有匹配的 `/api/*` 返回 404。
 */
export function createApi(deps: ApiDeps) {
  const { db, routines, serverUrl } = deps;
  const api = new Hono<ApiEnv>();

  api.onError(handleError);

  api.use("/api/*", async (c, next) => {
    const session = await findSession(db, c.req.header("cookie"));
    c.set("member", session?.member);
    c.set("sessionId", session?.id);
    if (session?.renewed) setSessionCookie(c, session.token);
    if (session && !serverUrl)
      routines.noteServerUrl(resolveServerUrl(undefined, (name) => c.req.header(name)));
    const open = PUBLIC.some(([method, path]) => c.req.method === method && path.test(c.req.path));
    if (!session && !open) throw new AppError("unauthenticated", "请先登录");
    await next();
  });

  const resources = [
    sessionApi,
    invitesApi,
    membersApi,
    passwordApi,
    machinesApi,
    botsApi,
    chatsApi,
    messagesApi,
    memoryApi,
    settingsApi,
    providersApi,
    routinesApi,
    // 0.2 的七条功能，各一个文件（PRD 6.1 节的分工表）。
    deliverablesApi,
    filesApi,
    readsApi,
    skillsApi,
    connectionsApi,
    overviewApi,
    uploadsApi,
  ];
  for (const resource of resources) api.route("/api", resource(deps));

  api.route("/", hooksApi(deps));

  api.all("/api/*", () => {
    throw new AppError("not-found", "没有这个接口");
  });

  return api;
}
