/**
 * 只给测试用的工具，正式代码不引用：每个测试文件一个临时数据库，一份接口的依赖（`testDeps`），加一个带着 cookie 调接口的小客户端。
 *
 * 临时数据库建在 `DATABASE_URL` 指向的那个 PostgreSQL 实例上，名字是 `minibot_test_<时间>_<随机串>`，
 * 所以同时跑的测试文件、别的检出里同时在跑的测试互不影响；测试结束后删掉。进程被强行结束时删不掉，
 * 下一次跑测试会顺手删掉一小时以前留下的。没有 `DATABASE_URL` 时这些测试要跳过，写法见 `useTestDatabase`。
 */
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before } from "node:test";
import {
  envApiKeyAuth,
  fauxProvider,
  type Provider,
  type ProviderAuthInteraction,
} from "@earendil-works/pi-ai";
import { type Hello, PROTOCOL_VERSION } from "@minibot/protocol";
import postgres from "postgres";
import type { WebSocket } from "ws";
import type { ApiDeps } from "./api/http.ts";
import { type Database, type Db, openDatabase } from "#core/db/client.ts";
import { callHandlers } from "./calls.ts";
import { createConnections } from "./connections.ts";
import { createEvents } from "#core/ws/events.ts";
import { createFileStore } from "./files.ts";
import { createHub, type Hub } from "#core/hub/hub.ts";
import { createJoinKey } from "./join-key.ts";
import { createModels, type Models } from "#core/llm/llm.ts";
import { createMachineAuth } from "./machine-auth.ts";
import { createPersist } from "./persist.ts";
import { type Clock, createRoutines } from "./routines.ts";
import { createTeamMemory } from "./team-memory.ts";
import { createRuns } from "./runs.ts";
import { createSkills } from "./skills.ts";
import { loadSettings } from "./settings.ts";

const adminUrl = process.env.DATABASE_URL;
const PREFIX = "minibot_test_";
const STALE_AFTER = 3600_000;

/**
 * 需要数据库的测试写在 `describe("…", { skip: skipWithoutDatabase }, () => { … })` 里：
 * 没有 `DATABASE_URL` 时整组跳过，测试报告里会写明原因，不会假装通过。
 */
export const skipWithoutDatabase: string | false = adminUrl
  ? false
  : "没有设置 DATABASE_URL，需要数据库的测试没有运行";

async function asAdmin(run: (sql: postgres.Sql) => Promise<void>): Promise<void> {
  const sql = postgres(adminUrl!, { max: 1, onnotice: false });
  try {
    await run(sql);
  } finally {
    await sql.end();
  }
}

function ready<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("临时数据库还没建好：只能在 test 里用");
  return value;
}

/**
 * 给所在的 `describe` 建一个临时数据库：开始前建库并执行迁移，全部测试结束后删库。在 `describe` 的回调里调用一次，
 * 这一组里的测试共用它，测试之间的数据不会自动清掉。
 * @returns 只能在 `test` 里读的 `db`（Drizzle 句柄）和 `url`（这个临时库的连接地址）
 */
export function useTestDatabase(): { readonly db: Db; readonly url: string } {
  const name = `${PREFIX}${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
  let database: Database | undefined;
  let url: string | undefined;

  before(async () => {
    if (!adminUrl) return;
    await asAdmin(async (sql) => {
      const old = await sql`select datname from pg_database where datname like ${`${PREFIX}%`}`;
      for (const { datname } of old) {
        const createdAt = Number.parseInt(String(datname).slice(PREFIX.length).split("_")[0]!, 36);
        if (Date.now() - createdAt < STALE_AFTER) continue;
        // 别的测试进程可能同时在删同一个残留的库，删不掉不影响这次测试
        await sql.unsafe(`drop database if exists "${datname}" with (force)`).catch(() => {});
      }
      // template0 不接受连接，以它为模板不会因为「模板库正被别人使用」而失败。
      await sql.unsafe(`create database "${name}" template template0`);
    });
    const target = new URL(adminUrl);
    target.pathname = `/${name}`;
    url = target.href;
    database = await openDatabase(url);
  });

  after(async () => {
    await database?.close();
    if (url)
      await asAdmin((sql) => sql.unsafe(`drop database if exists "${name}" with (force)`).then());
  });

  return {
    get db() {
      return ready(database).db;
    },
    get url() {
      return ready(url);
    },
  };
}

/** `testDeps` 里的加入密钥，测试里假扮 runner 发 `hello` 时用。 */
export const TEST_JOIN_KEY = "test-join-key";

/** `testDeps` 里的主机加入密钥（正式运行时每次启动随机生成，只交给主机 runner）。 */
export const TEST_HOST_KEY = "test-host-key";

let sharedModels: Promise<Models> | undefined;

// 一个测试进程共用一份模型运行时：只有两个假模型 `faux/m` 和 `faux/m2`，凭证目录是空的临时目录，不读这台机器上的配置。
function testModels(): Promise<Models> {
  sharedModels ??= createModels(mkdtempSync(join(tmpdir(), "minibot-test-pi-"))).then((models) => {
    const faux = fauxProvider({ provider: "faux", models: [{ id: "m" }, { id: "m2" }] });
    models.registerNativeProvider(faux.provider);
    return models;
  });
  return sharedModels;
}

/**
 * 一个可以走接入流程的假 provider，接入模型的测试用 `models.registerNativeProvider` 注册它：模型是假的（同 `fauxProvider`），
 * 登录、存凭证、判断是否已接入走的都是 pi 真的那一套。API key 方式是 pi 标准的一步密钥输入，也认环境变量 `envVar`。
 * @param options.oauth 账号登录的过程：用 `interaction` 提问和通知，正常返回就是登录成功，抛错就是失败。不给就只有 API key 一种方式
 */
export function loginableProvider(options: {
  id: string;
  name: string;
  models: string[];
  envVar: string;
  oauth?: ((interaction: ProviderAuthInteraction) => Promise<void>) | undefined;
}): Provider {
  const { oauth } = options;
  const faux = fauxProvider({ provider: options.id, models: options.models.map((id) => ({ id })) });
  return {
    ...faux.provider,
    name: options.name,
    auth: {
      apiKey: envApiKeyAuth(`${options.name} API key`, [options.envVar]),
      ...(oauth && {
        oauth: {
          name: `${options.name} 订阅`,
          login: async (interaction) => {
            await oauth(interaction);
            return { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3600_000 };
          },
          refresh: async (credential) => credential,
          toAuth: async (credential) => ({ apiKey: credential.access }),
        },
      }),
    },
  };
}

/**
 * 给测试装一份接口的依赖，接法和 `main.ts` 一样：hub 报上来的事经 `persist` 和 `runs` 写进 `db`，再由 `events` 通知网页。
 * 顺带插入 `settings` 那一行（`main.ts` 启动时也会做）。每调用一次得到一套新的 hub 和 events；同一个 `db` 上可以建多套。
 * 由 server 执行的工具调用经 hub 按 `calls.ts` 的表交出去，和 `main.ts` 一样；`routines.start`、`connections.start` 不会自动调用，
 * 用到连接的测试结束时要调用 `connections.close()`（结束本机命令的进程）。文件存在一个临时目录里。
 * @param over 要换掉的字段，如 `{ serverUrl: "https://bot.example.com" }`；换 `models` 时 `runs` 用的也是换过的那一份，
 *   换 `serverUrl` 时 `routines` 用的也是它。`clock` 是例行任务用的时钟，不写就是系统时钟
 * @returns 可以直接传给 `createApi` 的依赖。模型只有 `faux/m` 和 `faux/m2`，加入密钥是 `TEST_JOIN_KEY`、主机加入密钥是 `TEST_HOST_KEY`
 *   （换了 `joinKey` 时握手鉴权也用换过的；
 *   更换加入密钥会改数据库里的那一行，但这里起始的值不从数据库读）；
 *   Bot 拿到的 webhook 链接在没有网页请求过时是 `http://localhost:3000`
 */
export async function testDeps(
  db: Db,
  { clock, ...over }: Partial<ApiDeps> & { clock?: Clock } = {},
): Promise<ApiDeps> {
  await loadSettings(db);
  const joinKey = over.joinKey ?? createJoinKey(db, { stored: TEST_JOIN_KEY });
  const events = createEvents();
  const persist = createPersist(db, events);
  const teamMemory = createTeamMemory({ db, events });
  const admit = createMachineAuth({ db, events, joinKey: joinKey.current, hostKey: TEST_HOST_KEY });
  const hub = createHub(admit, {
    onConnect: persist.connected,
    onDisconnect: persist.disconnected,
    onLedger: persist.ledger,
    onMemory: persist.memory,
    onLateMemory: persist.lateMemory,
    calls: callHandlers(() => ({ routines, skills, connections, teamMemory })),
  });
  databases.set(hub, db);
  const models = over.models ?? (await testModels());
  const runs = createRuns({ db, hub, models, events });
  const skills = createSkills({ db, events });
  const connections =
    over.connections ?? createConnections({ db, hub, events, settled: runs.settled });
  const routines = createRoutines({
    db,
    runs,
    events,
    serverUrl: over.serverUrl,
    fallbackUrl: "http://localhost:3000",
    ...(clock && { clock }),
  });
  return {
    db,
    hub,
    models,
    events,
    persist,
    runs,
    routines,
    connections,
    files: createFileStore(db, mkdtempSync(join(tmpdir(), "minibot-test-files-"))),
    joinKey,
    serverUrl: undefined,
    ...over,
  };
}

/**
 * 假的 WebSocket 连接，代替 `ws` 的连接交给 hub 或 events：`sent` 记下 server 发来的每条消息（已解析），
 * `receive` 假装对方发来一条，`close` 假装连接关闭（server 主动关时 `closed` 里是关闭码和原因）。
 * 只实现了 hub 和 events 用到的成员，传进去时要转成 `WebSocket`（`asWebSocket`）。
 */
export class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  // 各个测试断言的消息种类不同，这里不限定类型。
  sent: any[] = [];
  closed?: { code: number; reason: string };
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close(code = 1005, reason = "") {
    this.closed = { code, reason };
    this.readyState = 3;
    this.emit("close");
  }
  receive(message: unknown) {
    this.emit("message", typeof message === "string" ? message : JSON.stringify(message));
  }
  /** 当成 `ws` 的连接传给 hub 或 events。 */
  asWebSocket(): WebSocket {
    return this as unknown as WebSocket;
  }
}

/**
 * 假扮一台 runner 连上 hub 并发 `hello`，不等握手鉴权的结果，给同步鉴权的 hub（`joinKeyOnly`）用。
 * 默认是机器 `m1`、名称「主机」、带 `host`、加入密钥 `TEST_JOIN_KEY`。
 * @param over 要换掉的 `hello` 字段；给了 `credential` 时不带加入密钥
 * @returns 这条假连接：`sent[0]` 是 hub 回的 `welcome`；被拒绝时 `closed` 有值
 */
export function connectRunner(hub: Hub, over: Partial<Hello> = {}): FakeSocket {
  const hello: Hello = {
    type: "hello",
    protocol: PROTOCOL_VERSION,
    ...(over.credential === undefined && { joinKey: TEST_JOIN_KEY }),
    machineId: "m1",
    name: "主机",
    os: "linux",
    arch: "x64",
    version: "0",
    host: true,
    running: [],
    ledger: "# 台账",
    ...over,
  };
  const ws = new FakeSocket();
  hub.attach(ws.asWebSocket());
  ws.receive(hello);
  return ws;
}

// `joinRunner` 记下的各台机器拿到的机器凭证，按数据库分开：同一个库上重新建的 hub（模拟 server 重启）也认得。
// 不是 `testDeps` 建的 hub 按 hub 自己分开。
const credentials = new WeakMap<object, Map<string, string>>();
const databases = new WeakMap<Hub, Db>();
const credentialsOf = (hub: Hub) => {
  const owner = databases.get(hub) ?? hub;
  const known = credentials.get(owner) ?? new Map<string, string>();
  credentials.set(owner, known);
  return known;
};

/**
 * 假扮一台 runner 走一遍和真的一样的握手，等到 hub 回 `welcome` 或关闭连接，给 `testDeps` 建的 hub 用。
 * 默认是主机 `m1`（名称「主机」，用 `TEST_HOST_KEY` 加入）；`host: false` 的用 `TEST_JOIN_KEY` 加入。
 * 这台机器在这个 hub（`testDeps` 建的按它的数据库算）上加入过时，自动换成用上次拿到的机器凭证连接；`over` 里给了 `joinKey` 或 `credential` 时照给的发。
 * @returns 这条假连接：`sent[0]` 是 `welcome`（新机器的带着 `credential`）；被拒绝时 `closed` 有值
 */
export async function joinRunner(hub: Hub, over: Partial<Hello> = {}): Promise<FakeSocket> {
  const machineId = over.machineId ?? "m1";
  const known = credentialsOf(hub);
  const saved = known.get(machineId);
  const proof =
    over.joinKey !== undefined || over.credential !== undefined
      ? {}
      : saved !== undefined
        ? { credential: saved }
        : { joinKey: over.host === false ? TEST_JOIN_KEY : TEST_HOST_KEY };
  const ws = connectRunner(hub, { ...proof, ...over });
  const deadline = Date.now() + 5000;
  while (ws.sent.length === 0 && !ws.closed) {
    if (Date.now() > deadline) throw new Error("hub 一直没有回 welcome");
    await new Promise((r) => setTimeout(r, 5));
  }
  const welcome = ws.sent[0];
  if (welcome?.type === "welcome" && welcome.credential) known.set(machineId, welcome.credential);
  else if (welcome?.type === "welcome" && over.credential) known.set(machineId, over.credential);
  return ws;
}

/**
 * 测试里记下的 `machineId` 在 `hub` 上的机器凭证（`joinRunner` 加入时拿到的）。
 * @throws 这台机器还没有用 `joinRunner` 加入过这个 hub
 */
export const credentialOf = (hub: Hub, machineId: string): string => {
  const credential = credentialsOf(hub).get(machineId);
  if (credential === undefined) throw new Error(`机器 ${machineId} 还没有用 joinRunner 加入过`);
  return credential;
};

/** `testClient` 一次调用的结果。`body` 是响应的 JSON，不是 JSON 时是 `undefined`。 */
export type TestResponse<T> = { status: number; body: T; setCookie: string[] };

/**
 * 包一层 Hono 应用，像浏览器一样记住 server 设置的 cookie 并在后面的请求里带上，用来测登录之后的接口。
 * 每调用一次 `testClient` 得到一个独立的「浏览器」。
 * @param app 有 `request` 方法的 Hono 应用，如 `createApi(await testDeps(db))`
 * @returns `get`、`post`、`put`、`patch`、`delete` 五个方法；类型参数是响应体的类型，不做运行时检查
 */
export function testClient(app: {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>;
}) {
  const jar = new Map<string, string>();
  async function call<T>(method: string, path: string, body?: unknown): Promise<TestResponse<T>> {
    const headers: Record<string, string> = {};
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await app.request(path, {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
    });
    const setCookie = res.headers.getSetCookie();
    for (const line of setCookie) {
      const [pair] = line.split(";");
      const at = pair!.indexOf("=");
      const [key, value] = [pair!.slice(0, at), pair!.slice(at + 1)];
      if (value === "" || /max-age=0/i.test(line)) jar.delete(key);
      else jar.set(key, value);
    }
    const parsed = (await res.json().catch(() => undefined)) as T;
    return { status: res.status, body: parsed, setCookie };
  }
  return {
    get: <T = unknown>(path: string) => call<T>("GET", path),
    post: <T = unknown>(path: string, body?: unknown) => call<T>("POST", path, body),
    put: <T = unknown>(path: string, body?: unknown) => call<T>("PUT", path, body),
    patch: <T = unknown>(path: string, body?: unknown) => call<T>("PATCH", path, body),
    delete: <T = unknown>(path: string) => call<T>("DELETE", path),
  };
}
