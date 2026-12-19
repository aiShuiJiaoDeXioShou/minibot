/**
 * 装配：按依赖顺序建好各功能的 service 和还没迁进 `features/` 的旧模块，挂上全部路由，把工具登记表交给 hub。
 * `main.ts` 和测试（`testing/app.ts` 的 `testDeps`）都用这里的 `assemble`，测试不另外接一遍线，不同的只有 `AppConfig` 里的几项。
 * 这里只建对象，不开始任何后台的工作：收拾上次没结束的任务、排定时、去连 MCP 服务、清文件由 `main.ts` 在开始监听前做。
 *
 * 依赖的先后：
 * - `events` 最先建，几乎每个模块都往网页发事件。
 * - hub 要先于 `runs`、`routines`、`connections` 建（它们用到 hub），所以工具登记表（`tools.ts`）经一个函数在被调用时才取这些模块。
 *   hub 报上来的机器、台账、Bot 记忆交给 `persist.ts` 写库；任务的回复和结果由 `runs.ts` 写库，它自己往 hub 上登记回调。
 * - 下发任务时由各功能提供的字段（`job-context.ts`）由这里交给 `runs`，功能不 import 它。
 * - 接口最后建（`createApi`）：每个请求先按 cookie 认登录会话，出错统一由 `handleError` 转成响应。
 */
import { Hono } from "hono";
import type { Db } from "#core/db/client.ts";
import { AppError } from "#core/errors.ts";
import { setSessionCookie } from "#core/http/cookie.ts";
import type { ApiEnv } from "#core/http/env.ts";
import { handleError } from "#core/http/errors.ts";
import { resolveServerUrl } from "#core/http/server-url.ts";
import { createHub } from "#core/hub/hub.ts";
import { type Models, streamHandler } from "#core/llm/llm.ts";
import { createEvents } from "#core/ws/events.ts";
import type { Authenticate } from "#core/ws/sockets.ts";
import { botsApi } from "./api/bots.ts";
import { chatsApi } from "./api/chats.ts";
import { connectionsApi } from "./api/connections.ts";
import { deliverablesApi } from "./api/deliverables.ts";
import { filesApi } from "./api/files.ts";
import type { ApiDeps } from "./api/http.ts";
import { invitesApi } from "./api/invites.ts";
import { machinesApi } from "./api/machines.ts";
import { membersApi } from "./api/members.ts";
import { memoryApi } from "./api/memory.ts";
import { messagesApi } from "./api/messages.ts";
import { overviewApi } from "./api/overview.ts";
import { passwordApi } from "./api/password.ts";
import { providersApi } from "./api/providers.ts";
import { readsApi } from "./api/reads.ts";
import { hooksApi, routinesApi } from "./api/routines.ts";
import { sessionApi } from "./api/session.ts";
import { settingsApi } from "./api/settings.ts";
import { skillsApi } from "./api/skills.ts";
import { uploadsApi } from "./api/uploads.ts";
import { findSession } from "./auth.ts";
import { createConnections } from "./connections.ts";
import { createFileStore } from "./files.ts";
import { jobContext } from "./job-context.ts";
import type { JoinKey } from "./join-key.ts";
import { createMachineAuth } from "./machine-auth.ts";
import { createPersist } from "./persist.ts";
import { type Clock, createRoutines } from "./routines.ts";
import { createRuns } from "./runs.ts";
import { createSkills, type Skills } from "./skills.ts";
import { createTeamMemory, type TeamMemory } from "./team-memory.ts";
import { callHandlers } from "./tools.ts";

/** `assemble` 的输入：`main.ts` 从环境变量和数据库里读出来，测试换成固定的值。 */
export type AppConfig = {
  /** 已经检查过、迁移完的数据库。 */
  db: Db;
  /** pi 的模型运行时。 */
  models: Models;
  /** 实际生效的加入密钥（环境变量 `MINIBOT_JOIN_KEY` 盖过数据库里的那一把时是环境变量的值）。 */
  joinKey: JoinKey;
  /** 主机加入密钥：只交给 server 自己拉起的主机 runner，凭它以主机加入。 */
  hostKey: string;
  /** 环境变量 `MINIBOT_URL` 的值（已去掉结尾的 `/`），没设时是 `undefined`，按网页的请求推断。 */
  serverUrl: string | undefined;
  /** 还没有网页请求可以推断地址时，Bot 拿到的 webhook 链接用的地址，如 `http://localhost:3000`。 */
  fallbackUrl: string;
  /** 连接（MCP）的 `${env:…}` 不许取的环境变量名：server 读模型凭证用的那些。不给就是没有。 */
  reservedEnv?: readonly string[];
  /** 成果和附件的文件存在哪个目录，不给就是数据目录下的 `files/`。 */
  filesDir?: string;
  /** 例行任务用的时钟，不给就是系统时钟。 */
  clock?: Clock;
};

/**
 * 装配好的一套 server：接口的全部依赖（`ApiDeps`）、不在 `ApiDeps` 里的几个模块，
 * `/ws` 握手时认网页连接的函数（交给 `core/ws/sockets.ts` 的 `mountSockets`），和挂好全部路由的 HTTP 应用。
 */
export type App = ApiDeps & {
  /** 团队记忆（D6）：`team_memory` 工具的处理函数。 */
  teamMemory: TeamMemory;
  /** 技能（D4）：`skill` 工具的处理函数。 */
  skills: Skills;
  /** 按 cookie 认出网页的 `/ws` 连接是哪个登录会话的，和 HTTP 接口认的是同一个。 */
  authenticate: Authenticate;
  /**
   * HTTP 应用：`/api/health`、`/api/stream`（模型转发，runner 用任务令牌调）、`createApi` 的全部接口。
   * 网页的静态文件不在这里，由 `main.ts` 挂在后面。
   */
  http: Hono;
};

/**
 * 按依赖顺序建好全部模块和 HTTP 应用（见本文件开头）。每调用一次得到一套新的 hub 和 events。
 * 不开始任何后台的工作，也不监听端口。
 */
export function assemble(config: AppConfig): App {
  const { db, models, joinKey, serverUrl } = config;
  const events = createEvents();
  const persist = createPersist(db, events);
  const teamMemory = createTeamMemory({ db, events });
  const admit = createMachineAuth({
    db,
    events,
    joinKey: joinKey.current,
    hostKey: config.hostKey,
  });
  const hub = createHub(admit, {
    onConnect: persist.connected,
    onDisconnect: persist.disconnected,
    onLedger: persist.ledger,
    onMemory: persist.memory,
    onLateMemory: persist.lateMemory,
    calls: callHandlers(() => ({ routines, skills, connections, teamMemory })),
  });
  const runs = createRuns({
    db,
    hub,
    models,
    events,
    jobContext: (input) => jobContext(db, input),
  });
  const skills = createSkills({ db, events });
  const connections = createConnections({
    db,
    hub,
    events,
    ...(config.reservedEnv && { reservedEnv: config.reservedEnv }),
    settled: runs.settled,
  });
  const routines = createRoutines({
    db,
    runs,
    events,
    serverUrl,
    fallbackUrl: config.fallbackUrl,
    ...(config.clock && { clock: config.clock }),
  });
  const files = createFileStore(db, config.filesDir);
  const deps: ApiDeps = {
    db,
    hub,
    models,
    events,
    persist,
    runs,
    routines,
    connections,
    files,
    joinKey,
    serverUrl,
  };

  const http = new Hono();
  http.get("/api/health", (c) => c.json({ ok: true }));
  const stream = streamHandler(models, hub.authorize);
  http.post("/api/stream", (c) => stream(c.req.raw));
  // 其余的 /api/* 都在这里，没有匹配的也由它返回 404，不会落到 main.ts 挂的网页上。
  http.route("/", createApi(deps));

  return {
    ...deps,
    teamMemory,
    skills,
    authenticate: async (cookie) => {
      const session = await findSession(db, cookie);
      return session && { sessionId: session.id, member: session.member };
    },
    http,
  };
}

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
 * 创建网页用的全部 HTTP 接口：`/api/*`（路径里已经带 `/api`），和例行任务的 webhook 入口 `/hook/:token`
 * （不在 `/api` 下，不用登录）。接口的路径、请求体和响应体以 `@minibot/protocol/api` 里的 `Api` 为准。
 * `assemble` 建 `App.http` 时调用一次；测试要拿换过几项依赖的接口时也可以直接调用。
 *
 * - 每个 `/api/*` 请求先按 cookie 认登录会话，当前成员放进 `ApiEnv`；只有 `PUBLIC` 里的接口不用登录，其余的没登录一律 401。
 *   登录过的请求顺带把推断出的 server 地址告诉 `routines`（`noteServerUrl`）：Bot 建 webhook 时没有请求可以推断，用的是它。
 * - 出错的响应都是 `{ "error": "原因" }`，由 `core/http/errors.ts` 的 `handleError` 统一转换。没有匹配的 `/api/*` 返回 404。
 * - 加一类还按旧写法的资源：在 `api/` 下新建一个文件，导出一个收 `ApiDeps`、返回 `Hono<ApiEnv>` 的函数，在下面的 `resources` 里加一项。
 *   `/api/runner/` 下的是 runner 用任务令牌调的，不要求登录，处理函数第一步用 `runnerJob` 认任务。
 * @param deps 接口用到的依赖，原样传给每类资源
 */
export function createApi(deps: ApiDeps): Hono<ApiEnv> {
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
