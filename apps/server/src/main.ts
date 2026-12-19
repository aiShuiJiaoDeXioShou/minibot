/**
 * server 进程：检查数据库并执行迁移（PRD D-3），提供 HTTP 接口和网页，在 `/ws/runner` 上接受 runner 的 WebSocket 连接、
 * 在 `/ws` 上接受网页的连接（`core/ws/sockets.ts`），在 `/api/stream` 上转发 runner 的模型请求；开始监听后在本机拉起主机 runner（PRD D-8）。
 *
 * 各模块之间怎么接在这里定：hub 报上来的机器、台账、Bot 记忆交给 `persist.ts` 写库，任务的回复和结果由 `runs.ts` 写库
 * （它自己往 hub 上登记），写完由 `core/ws/events.ts` 通知网页；接口要用的东西装进一个 `ApiDeps` 传给 `createApi`。
 * 开始监听之前先收拾上次进程退出时没结束的任务（`runs.recover`），再把例行任务排上定时（`routines.start`）。
 * Bot 调由 server 执行的工具（`routine` 等）时，hub 按 `calls.ts` 的表转给各自的模块；hub 要先建好（`runs`、`routines` 都用到它），所以表里经一个函数取模块。
 *
 * 环境变量：`DATABASE_URL`（必填）、`PORT`（默认 3000）、`HOST`（监听哪个地址，不设就监听全部；放在反向代理后面时设成 `127.0.0.1`）、`MINIBOT_HOME`（数据目录）、`MINIBOT_JOIN_KEY`（盖过数据库里的加入密钥）、
 * `MINIBOT_URL`（机器和外部系统访问 server 用的地址，如 `https://bot.example.com`；不设时按网页的请求推断）。
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type { ApiDeps } from "./api/http.ts";
import { createApi } from "./api/index.ts";
import { findSession } from "./auth.ts";
import { DatabaseSetupError, openDatabase } from "#core/db/client.ts";
import { callHandlers } from "./calls.ts";
import { createConnections } from "./connections.ts";
import { createEvents } from "#core/ws/events.ts";
import { createFileStore, startSweeping } from "./files.ts";
import { hostRunnerEnv, hostRunnerExecArgv } from "./host-runner.ts";
import { createHub } from "#core/hub/hub.ts";
import { createJoinKey, newJoinKey } from "./join-key.ts";
import {
  createModels,
  credentialEnvNames,
  settleCredentials,
  streamHandler,
} from "#core/llm/llm.ts";
import { createMachineAuth } from "./machine-auth.ts";
import { createPersist } from "./persist.ts";
import { createTeamMemory } from "./team-memory.ts";
import { createRoutines } from "./routines.ts";
import { createRuns } from "./runs.ts";
import { createSkills } from "./skills.ts";
import { loadSettings } from "./settings.ts";
import { mountSockets } from "#core/ws/sockets.ts";

// 配置写错了：打印原因并退出，和数据库没准备好时一样不带调用栈。
function configError(message: string): never {
  console.error(message);
  process.exit(1);
}

// `MINIBOT_URL` 会原样拼进加机器的命令和 webhook 链接，所以启动时就检查，并去掉结尾的 `/`。
function readServerUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim().replace(/\/+$/, "");
  if (!value) return undefined;
  if (!/^https?:\/\//.test(value) || !URL.canParse(value))
    configError(`MINIBOT_URL 要写成 http:// 或 https:// 开头的地址，现在是：${raw}`);
  return value;
}

const { db } = await openDatabase(process.env.DATABASE_URL).catch((error: unknown) => {
  // 数据库没准备好是部署的问题，只打印说明；其他异常是程序的问题，连同调用栈一起打印。
  console.error(error instanceof DatabaseSetupError ? error.message : error);
  process.exit(1);
});
// 加入密钥存在数据库里，第一次启动时生成，可以在网页上更换。环境变量可以盖过它（不改数据库里的值），这时不能在网页上更换。
const settings = await loadSettings(db);
const joinKey = createJoinKey(db, { stored: settings.joinKey, env: process.env.MINIBOT_JOIN_KEY });
const serverUrl = readServerUrl(process.env.MINIBOT_URL);
const models = await createModels();
// 主机 runner 不继承这些环境变量：上面的 Bot 执行的命令不应该读到模型的凭证。
const credentialEnv = await credentialEnvNames(models);
const events = createEvents();
const persist = createPersist(db, events);
const teamMemory = createTeamMemory({ db, events });
// 主机加入密钥：每次启动生成，只交给自己拉起的主机 runner，凭它以主机加入（团队的加入密钥不能）。不存库、不打印。
const hostKey = newJoinKey();
const admit = createMachineAuth({ db, events, joinKey: joinKey.current, hostKey });
const hub = createHub(admit, {
  onConnect: persist.connected,
  onDisconnect: persist.disconnected,
  onLedger: persist.ledger,
  onMemory: persist.memory,
  onLateMemory: persist.lateMemory,
  calls: callHandlers(() => ({ routines, skills, connections, teamMemory })),
});
const runs = createRuns({ db, hub, models, events });
const skills = createSkills({ db, events });
const connections = createConnections({
  db,
  hub,
  events,
  reservedEnv: credentialEnv,
  settled: runs.settled,
});
const port = Number(process.env.PORT ?? 3000);
// 不设时监听全部地址。主机 runner 连本机：监听的是某一个具体地址时连那个地址，否则连回环地址。
const host = process.env.HOST?.trim() || undefined;
const localAddress =
  !host || host === "0.0.0.0" || host === "::"
    ? "127.0.0.1"
    : host.includes(":")
      ? `[${host}]`
      : host;
const routines = createRoutines({
  db,
  runs,
  events,
  serverUrl,
  fallbackUrl: `http://localhost:${port}`,
});
const interrupted = await runs.recover();
if (interrupted > 0) console.log(`上次退出时有 ${interrupted} 个任务没结束，已标成失败`);
await routines.start();
void connections.start();
const files = createFileStore(db);
// 删 Bot、删对话、删成果之后没人引用的文件，和一直没发出去的附件，每小时清一次。
startSweeping(files);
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

const app = new Hono();
app.get("/api/health", (c) => c.json({ ok: true }));
const stream = streamHandler(models, hub.authorize);
app.post("/api/stream", (c) => stream(c.req.raw));
// 其余的 /api/* 都在这里，没有匹配的也由它返回 404，不会落到下面的网页上。
app.route("/", createApi(deps));
// 构建后 web 在 bundle 旁边的 web/；开发时没有这个目录，页面由 vite 提供。
const webRoot = fileURLToPath(new URL("./web", import.meta.url));
if (existsSync(webRoot)) {
  app.use("*", serveStatic({ root: webRoot }));
  // 前端路由的地址（如 /machines）没有对应的文件，一律返回 index.html。
  app.get("*", serveStatic({ root: webRoot, path: "index.html" }));
}

// 加入密钥不打印：日志（装成服务后是 journal）比网页的设置页有更多人看得到。
const server = serve({ fetch: app.fetch, port, ...(host && { hostname: host }) }, () => {
  console.log(`server: http://${host ?? "localhost"}:${port}（加入密钥在网页的「设置」里查看）`);
  spawnHostRunner();
});
server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE")
    configError(`端口 ${port} 已经被别的进程占用。结束那个进程，或者用环境变量 PORT 换一个端口。`);
  if (error.code === "EADDRNOTAVAIL") configError(`HOST 写的地址 ${host} 不是这台机器上的地址。`);
  throw error;
});

mountSockets(server, {
  hub,
  events,
  // `/ws` 的握手按 cookie 认成员，和 HTTP 接口认的是同一个登录会话。
  authenticate: async (cookie) => {
    const session = await findSession(db, cookie);
    return session && { sessionId: session.id, member: session.member };
  },
});

let stopping = false;
let hostRunner: ReturnType<typeof spawn> | undefined;

// 用同一个 Node 和同一个入口文件启动 runner：开发时是 cli.ts，发布后是 dist 里的 cli.js。
// 参数和环境变量里 server 自己的密钥都去掉，见 host-runner.ts。
function spawnHostRunner() {
  const args = [
    ...hostRunnerExecArgv(process.execArgv),
    // Node 运行入口文件时，argv[1] 一定是这个文件的路径。
    process.argv[1]!,
    "runner",
    "--server",
    `http://${localAddress}:${port}`,
    "--name",
    "主机",
    "--host",
  ];
  // 主机加入密钥经环境变量给：写在参数里的话，这台机器上的所有用户用 ps 都看得到。runner 读进去之后会从自己的环境里去掉。
  // 它只在主机 runner 第一次加入（或者数据目录被清掉）时用到，平时主机 runner 用数据目录里的机器凭证连接，和别的机器一样。
  const env = { ...hostRunnerEnv(process.env, credentialEnv), MINIBOT_JOIN_KEY: hostKey };
  hostRunner = spawn(process.execPath, args, { stdio: "inherit", env });
  hostRunner.on("exit", () => {
    if (!stopping) setTimeout(spawnHostRunner, 1000);
  });
}

// SIGINT、SIGTERM 的默认处理不触发 exit 事件，主机 runner 会留下来，所以自己处理。
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    stopping = true;
    routines.stop();
    hostRunner?.kill();
    // 账号登录的令牌正在刷新时，等新的令牌写进文件再退出；本机命令类型的连接的进程要结束掉，不留下来。
    void Promise.all([settleCredentials(models), connections.close()]).finally(() =>
      process.exit(0),
    );
  });
