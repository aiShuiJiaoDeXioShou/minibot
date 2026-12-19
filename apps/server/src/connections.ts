/**
 * 连接（MCP，D5）：`mcp` 工具的处理函数、server 和各个 MCP 服务之间的连接（远程的 HTTP，或者在 server 这台机器上运行的命令）、
 * 连接工具的调用（`mcp_tool`）、凭证的展开和凭证卡片，以及任务下发时这个 Bot 能用的工具清单。接口在 `api/connections.ts`，
 * 和 MCP 服务说话的客户端在 `mcp-client.ts`。
 *
 * 几个不明显的选择：
 * - 是否连上、出错原因、工具的参数定义只在进程里（`live`），不落库，和机器是否在线一样；表里的 `tools` 只是最近一次连上时的名称和说明，
 *   给网页在断开、停用时也能显示。一个 server 进程只建一个（`createConnections`），`jobMcpTools` 经 `db` 找到它。
 * - 值的三种写法（`${secret:NAME}`、`${env:NAME}`、直接写的值）存原文，只在去连的那一刻展开（`expand`）。展开出来的凭证和环境变量的值
 *   记在这条连接的 `hidden` 里：MCP 服务的报错、工具结果交给模型或网页、写进日志之前都先把它们抹成 `***`（`scrub`）。
 * - 每次去连都给这条连接换一个新的代号（`gen`）：改设置、填凭证、重连同时发生时，只有最后一次的结果算数，旧的连上了也立刻断开。
 * - 连上之后断开（命令退出，或者远程服务定时 `ping` 不通、调用时连不上）按 1～60 秒退避自动重连；连不上也一样重试，
 *   只有缺凭证、停用、`${env:…}` 引用的变量不存在或不让引用、服务返回重定向、鉴权失败这几种不重试，
 *   等设置或凭证变了（或 `reconnect`）再连。
 *   鉴权失败不重试：凭证填错或失效时每分钟再试一次也不会好，还可能让服务把这个令牌限流或锁住。
 * - 本机命令的进程只拿到 `PATH`、`HOME` 和这条连接写明的环境变量（PRD X-1）。
 * - 凭证卡片是消息里的一段（`Part` 的 `secret`）。任务还在执行时卡片在 hub 的内存里，改它用 `hub.replacePart`；
 *   任务结束后在 `messages` 表里，按 jsonb 包含查出来改，并发 `part` 事件。
 */
import { createHash } from "node:crypto";
import {
  type JobMcpTool,
  MCP_TOOL_NAME_MAX,
  type McpArgs,
  type McpToolArgs,
  type McpTransportArgs,
  mcpToolName,
  type OwnerArg,
  RESULT_IMAGE_MAX_BYTES,
  RESULT_IMAGES_MAX,
  RESULT_TEXT_MAX,
  type ResultImage,
} from "@minibot/protocol";
import type { Connection, ConnectionStatus, Message, Owner, Part } from "@minibot/protocol/api";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { byBytes, type Db, pgErrorCode } from "#core/db/client.ts";
import type { Events } from "#core/ws/events.ts";
import type { CallReply, CallSource, Hub } from "#core/hub/hub.ts";
import {
  connectHttp,
  connectStdio,
  McpAuthError,
  type McpCallResult,
  type McpClient,
  McpSettingsError,
  type McpToolInfo,
} from "./mcp-client.ts";
import { bots, connectionSecrets, connections, machines, messages } from "#core/db/schema/index.ts";

type Row = typeof connections.$inferSelect;
type SecretPart = Extract<Part, { kind: "secret" }>;

// 连接名称最多几个字符（PRD X-2）。
const CONNECTION_NAME_MAX = 32;
const NAME_RULE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// `${secret:NAME}`、`${env:NAME}` 的 NAME（PRD X-4）。
const REF_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const PLACEHOLDER = /\$\{(secret|env):([^}]*)\}/g;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const VALUE_MAX = 4096;
const ENTRIES_MAX = 50;
const HINT_MAX = 500;
/** 凭证的值最多几个字符（`PUT /api/connections/:id/secrets/:name`）。 */
export const SECRET_VALUE_MAX = 10_000;

// 握手和取工具清单最多等多久；`mcp` 的 add 等动作会等这次去连的结果，所以要比 runner 等 `result` 的 60 秒短。
const CONNECT_TIMEOUT_MS = 30_000;
// 一次连接工具的调用最多等多久（PRD X-6）。runner 那边比它多等一会儿，好收到这里给的原因。
const TOOL_CALL_TIMEOUT_MS = 5 * 60_000;
const PING_INTERVAL_MS = 30_000;
const PING_TIMEOUT_MS = 10_000;
const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 60_000;

// ---- 纯函数：名称、设置、值的展开 ----

/**
 * 检查连接的名称（规则同技能的 `name`，最多 32 个字符）。
 * @throws 不合规时抛错，原因写明违反了哪条，给模型看
 */
export function checkName(name: string): string {
  const value = name.trim();
  if (value.length > CONNECTION_NAME_MAX)
    throw new Error(`连接的名称最多 ${CONNECTION_NAME_MAX} 个字符：${value}`);
  if (!NAME_RULE.test(value))
    throw new Error(
      `连接的名称只能用小写字母、数字和连字符，不能以连字符开头或结尾，也不能有连续的连字符：${value}`,
    );
  return value;
}

// 一个值里的 `${…}` 写法是否合规，合规时返回它引用的凭证名称。
function checkValue(value: string, where: string): string[] {
  if (value.length > VALUE_MAX) throw new Error(`${where} 的值超过 ${VALUE_MAX} 个字符`);
  if (/[\r\n\0]/.test(value)) throw new Error(`${where} 的值里不能有换行`);
  const secrets: string[] = [];
  for (const [, kind, name] of value.matchAll(PLACEHOLDER)) {
    if (!REF_NAME.test(name!))
      throw new Error(
        `${where} 里的 \${${kind}:${name}} 写得不对：名称只能用大写字母、数字和下划线，以字母开头，最多 64 个字符`,
      );
    if (kind === "secret") secrets.push(name!);
  }
  const rest = value.replace(PLACEHOLDER, "");
  if (/\$\{(secret|env)(:|\b)/.test(rest))
    throw new Error(`${where} 里的 \${secret:…} 或 \${env:…} 没有写完整`);
  return secrets;
}

/**
 * 检查并整理 Bot 写的连接设置：地址、请求头、命令、参数、环境变量。值只检查 `${…}` 的写法，不展开。
 * @returns 整理过的设置（去掉地址和命令两端的空白，缺的字段补成空的）
 * @throws 不合规时抛错，原因给模型看
 */
export function checkTransport(t: McpTransportArgs): McpTransportArgs {
  if (t.kind === "http") {
    const url = t.url.trim();
    if (url.includes("${"))
      throw new Error(
        "地址里不能写 ${…}：凭证放在请求头里，如 Authorization: Bearer ${secret:TOKEN}",
      );
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol))
      throw new Error(`地址要是 http:// 或 https:// 开头的完整地址：${url}`);
    const headers = t.headers ?? {};
    if (Object.keys(headers).length > ENTRIES_MAX) throw new Error(`请求头最多 ${ENTRIES_MAX} 个`);
    for (const [name, value] of Object.entries(headers)) {
      if (!HEADER_NAME.test(name)) throw new Error(`请求头的名称不对：${name}`);
      checkValue(value, `请求头 ${name}`);
    }
    return { kind: "http", url, headers };
  }
  const command = t.command.trim();
  if (command.length > 1000 || command.includes("\0")) throw new Error("命令太长或含有非法字符");
  if (command.includes("${")) throw new Error("命令里不能写 ${…}：凭证放在环境变量里");
  const args = t.args ?? [];
  if (args.length > 100) throw new Error("参数最多 100 个");
  for (const arg of args) {
    if (arg.length > VALUE_MAX || arg.includes("\0")) throw new Error("参数太长或含有非法字符");
    if (/\$\{(secret|env):/.test(arg))
      throw new Error("参数里不能写 ${secret:…}、${env:…}：凭证放在环境变量里");
  }
  const env = t.env ?? {};
  if (Object.keys(env).length > ENTRIES_MAX) throw new Error(`环境变量最多 ${ENTRIES_MAX} 个`);
  for (const [name, value] of Object.entries(env)) {
    if (!ENV_NAME.test(name)) throw new Error(`环境变量的名称不对：${name}`);
    checkValue(value, `环境变量 ${name}`);
  }
  return { kind: "stdio", command, args, env };
}

/** 一条连接的设置里引用到的全部 `${secret:…}`，按名称排序、去重。 */
export function secretRefs(values: Record<string, string>): string[] {
  const names = new Set<string>();
  for (const value of Object.values(values))
    for (const [, kind, name] of value.matchAll(PLACEHOLDER))
      if (kind === "secret" && REF_NAME.test(name!)) names.add(name!);
  return [...names].toSorted();
}

const rowValues = (row: Pick<Row, "transport" | "headers" | "env">) =>
  row.transport === "http" ? row.headers : row.env;

// server 自己的配置：数据库地址和 PostgreSQL 客户端读的变量、`MINIBOT_` 开头的（加入密钥、数据目录等）。
// 连接的地址由 Bot 定，Bot 又可能被网页、文件里的内容诱导，所以 `${env:…}` 不能取这些，否则一条请求头就能把它们发到任意地址。
const SERVER_ENV = /^(?:DATABASE_URL|PG[A-Z]+|MINIBOT_[A-Z0-9_]*)$/;

/**
 * 把值里的 `${secret:NAME}`、`${env:NAME}` 换成真正的值。
 * @param hidden 换进去的值都加进这里，之后用来抹掉报错里的凭证
 * @param reserved 另外不许 `${env:…}` 取的变量名：server 读模型凭证用的那些（`core/llm/llm.ts` 的 `credentialEnvNames`）
 * @throws 凭证没填、环境变量不存在、引用的是 server 自己用的变量时抛错（调用方先确认凭证都填了）
 */
export function expand(
  value: string,
  secrets: ReadonlyMap<string, string>,
  env: Readonly<Record<string, string | undefined>>,
  hidden: Set<string>,
  reserved: ReadonlySet<string> = new Set(),
): string {
  return value.replace(PLACEHOLDER, (_, kind: string, name: string) => {
    if (kind === "env" && (SERVER_ENV.test(name) || reserved.has(name)))
      throw new Error(
        `环境变量 ${name} 是 server 自己用的（数据库、加入密钥、模型凭证），不能给连接用。要成员提供的凭证写成 \${secret:${name}}`,
      );
    const found = kind === "secret" ? secrets.get(name) : env[name];
    if (found === undefined)
      throw new Error(
        kind === "secret" ? `凭证 ${name} 还没有填` : `环境变量 ${name} 在 server 的进程里不存在`,
      );
    if (found) hidden.add(found);
    return found;
  });
}

/** 把文字里出现的凭证换成 `***`。长的先换，免得一个值是另一个的一部分时只换掉一半。 */
export function scrub(text: string, hidden: Iterable<string>): string {
  let out = text;
  for (const value of [...hidden].toSorted((a, b) => b.length - a.length))
    if (value) out = out.split(value).join("***");
  return out;
}

/**
 * 同一个 Bot 能用的工具交给模型时的名字：按 `mcpToolName` 生成，和前面的重名时同样截短加哈希（PRD X-6）。
 * @param pairs 连接名和工具原名，按交给模型的顺序
 */
export function modelNames(pairs: { connection: string; tool: string }[]): string[] {
  const used = new Set<string>();
  return pairs.map(({ connection, tool }) => {
    const hash = createHash("sha256").update(`${connection}\n${tool}`).digest("hex");
    let name = mcpToolName(connection, tool, hash);
    if (used.has(name)) name = `${name.slice(0, MCP_TOOL_NAME_MAX - 9)}_${hash.slice(0, 8)}`;
    used.add(name);
    return name;
  });
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * 把 MCP 服务的调用结果变成交给模型的内容（PRD X-6）：文字拼在一起，超过 `RESULT_TEXT_MAX` 截断并写明；
 * 图片最多 `RESULT_IMAGES_MAX` 张、每张不超过 `RESULT_IMAGE_MAX_BYTES`，多的和超大的写成一行说明；别的内容也写成一行说明。
 * @param hidden 要抹掉的凭证
 * @throws 服务报告出错（`isError`）时抛错，错误信息是它给的文字
 */
export function toolReply(result: McpCallResult, hidden: Iterable<string>): CallReply {
  const texts: string[] = [];
  const notes: string[] = [];
  const images: ResultImage[] = [];
  for (const item of result.content) {
    if (!isObject(item)) continue;
    if (item.type === "text" && typeof item.text === "string") texts.push(item.text);
    else if (item.type === "image" && typeof item.data === "string") {
      const mime = typeof item.mimeType === "string" ? item.mimeType : "image/png";
      const bytes = Math.floor((item.data.length * 3) / 4);
      if (!mime.startsWith("image/")) notes.push(`（返回了一项 ${mime} 内容，这里不能显示）`);
      else if (images.length >= RESULT_IMAGES_MAX)
        notes.push(`（还有一张图片没有带上：一次最多 ${RESULT_IMAGES_MAX} 张）`);
      else if (bytes > RESULT_IMAGE_MAX_BYTES)
        notes.push(`（还有一张图片没有带上：超过 ${RESULT_IMAGE_MAX_BYTES / 1024 / 1024} MB）`);
      else images.push({ mime, data: item.data });
    } else if (item.type === "resource" && isObject(item.resource)) {
      const { text, uri } = item.resource;
      if (typeof text === "string") texts.push(text);
      else notes.push(`（返回了一个资源 ${String(uri ?? "")}，不是文字，这里不能显示）`);
    } else if (item.type === "resource_link")
      notes.push(`（资源链接：${String(item.name ?? "")} ${String(item.uri ?? "")}）`);
    else notes.push(`（返回了一项 ${String(item.type)} 类型的内容，这里不能显示）`);
  }
  if (texts.length === 0 && result.structuredContent !== undefined)
    texts.push(JSON.stringify(result.structuredContent));
  let content = scrub([...texts, ...notes].join("\n"), hidden);
  if (content.length > RESULT_TEXT_MAX)
    content = `${content.slice(0, RESULT_TEXT_MAX)}\n…（结果太长，后面 ${content.length - RESULT_TEXT_MAX} 个字符没有带上）`;
  if (result.isError) throw new Error(content || "MCP 服务报告调用出错，没有给原因");
  return { content: content || "（工具没有返回内容）", ...(images.length > 0 && { images }) };
}

function checkHints(hints: Record<string, string> | undefined, refs: string[]) {
  for (const [name, hint] of Object.entries(hints ?? {})) {
    if (!refs.includes(name))
      throw new Error(`secretHints 里的 ${name} 没有在设置里以 \${secret:${name}} 引用`);
    if (hint.length > HINT_MAX) throw new Error(`secretHints 里每条说明最多 ${HINT_MAX} 个字符`);
  }
}

const transportColumns = (t: McpTransportArgs) =>
  t.kind === "http"
    ? {
        transport: "http" as const,
        url: t.url,
        headers: t.headers ?? {},
        command: null,
        args: [],
        env: {},
      }
    : {
        transport: "stdio" as const,
        url: null,
        headers: {},
        command: t.command,
        args: t.args ?? [],
        env: t.env ?? {},
      };

function uniqueViolation(error: unknown, name: string, ownerBotId: string | null): never {
  if (pgErrorCode(error) === "23505")
    throw new Error(
      `已经有一条${ownerBotId === null ? "团队共享的" : "你自己的"}连接叫 ${name}，要改它用 update`,
    );
  throw error;
}

function statusText(s: {
  status: ConnectionStatus;
  error?: string | undefined;
  missing: string[];
}): string {
  if (s.status === "connected") return "已连上";
  if (s.status === "waiting") return `等待凭证（还缺 ${s.missing.join("、")}）`;
  if (s.status === "disabled") return "已停用";
  if (s.status === "connecting") return "正在连接";
  return `出错：${s.error ?? "原因不明"}`;
}

// ---- 进程里的连接 ----

type Live = {
  status: ConnectionStatus;
  error?: string | undefined;
  /** 还缺的凭证（`waiting` 时）。 */
  missing: string[];
  client?: McpClient | undefined;
  tools: McpToolInfo[];
  hidden: Set<string>;
  /** 最近一次去连时的名称，只用来写日志。 */
  name?: string;
  gen: number;
  attempt: number;
  retry?: NodeJS.Timeout | undefined;
  ping?: NodeJS.Timeout | undefined;
};

/** 一次去连的结果，写进工具结果和 `secret-filled` 那一行。 */
type Outcome = {
  status: ConnectionStatus;
  tools: number;
  missing: string[];
  error?: string;
};

/** 连接这一层，见 `createConnections`。 */
export type Connections = ReturnType<typeof createConnections>;

const registry = new WeakMap<Db, Connections>();

const ownerOf = (row: Pick<Row, "ownerBotId">): Owner =>
  row.ownerBotId === null ? { kind: "team" } : { kind: "bot", botId: row.ownerBotId };
const ownerWord = (row: Pick<Row, "ownerBotId">) =>
  row.ownerBotId === null ? "团队共享的" : "你自己的";

function transportOf(row: Row): Connection["transport"] {
  return row.transport === "http"
    ? { kind: "http", url: row.url ?? "", headers: row.headers }
    : { kind: "stdio", command: row.command ?? "", args: row.args, env: row.env };
}

function describe(name: string, outcome: Outcome): string {
  if (outcome.status === "connected") return `连接 ${name} 已连上，提供 ${outcome.tools} 个工具。`;
  if (outcome.status === "waiting")
    return `连接 ${name} 在等待凭证：${outcome.missing.join("、")}。已经在你的回复里放了凭证卡片，成员填好后 server 会自动去连，填完的结果会出现在对话里；不要让成员把值发在对话里。`;
  if (outcome.status === "disabled") return `连接 ${name} 已停用。`;
  return `连接 ${name} 连不上：${outcome.error ?? "原因不明"}。server 会自动重试；设置写错了就用 update 改。`;
}

/**
 * 创建连接这一层。一个 server 进程只建一个；`start` 之后才会去连库里的连接，`close` 断开全部（结束本机命令的进程）。
 * @param deps `hub` 用来往执行中的回复里加凭证卡片、查这次任务的工具清单；`events` 发 `changed: connections`、`message`、`part`；
 *   `env` 是 `${env:…}` 取值和本机命令的 `PATH`、`HOME` 的来源，默认是 server 进程的环境变量；
 *   `reservedEnv` 是 `${env:…}` 不许取的模型凭证变量（见 `expand`）；
 *   `settled` 等执行完的任务把回复存进库（改已入库的卡片之前调用，免得被刚结束的任务的最终内容盖掉）
 */
export function createConnections(deps: {
  db: Db;
  hub: Hub;
  events: Events;
  env?: Readonly<Record<string, string | undefined>>;
  reservedEnv?: readonly string[];
  settled?: () => Promise<void>;
}) {
  const { db, hub, events } = deps;
  const env = deps.env ?? process.env;
  const reserved = new Set(deps.reservedEnv);
  const live = new Map<string, Live>();
  let stopped = false;

  const changed = () => events.publish({ type: "changed", resource: "connections" });

  function stateOf(id: string): Live {
    let state = live.get(id);
    if (!state) {
      state = {
        status: "connecting",
        missing: [],
        tools: [],
        hidden: new Set(),
        gen: 0,
        attempt: 0,
      };
      live.set(id, state);
    }
    return state;
  }

  function clearTimers(state: Live) {
    clearTimeout(state.retry);
    clearInterval(state.ping);
    state.retry = undefined;
    state.ping = undefined;
  }

  // 断开进程里的连接（不改状态）。关闭出的错只打印：它发生在定时器和事件回调里。
  function drop(state: Live) {
    clearTimers(state);
    const client = state.client;
    state.client = undefined;
    if (client)
      void client.close().catch((error: unknown) => console.error("断开连接出错：", error));
  }

  function set(state: Live, status: ConnectionStatus, error?: string, missing: string[] = []) {
    state.status = status;
    state.error = error;
    state.missing = missing;
    changed();
  }

  function retryLater(id: string, state: Live, gen: number) {
    if (stopped) return;
    const delay = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** state.attempt);
    state.attempt += 1;
    state.retry = setTimeout(() => {
      if (state.gen === gen) void connect(id);
    }, delay);
    state.retry.unref();
  }

  // 连上之后断开了：标成出错，退避重连。`gen` 不是当前的说明已经有新的一次去连，不管它。
  function lost(id: string, gen: number, reason: string) {
    const state = live.get(id);
    if (!state || state.gen !== gen || state.status !== "connected") return;
    drop(state);
    const text = scrub(reason, state.hidden);
    console.log(`连接 ${state.name ?? id} 断开了：${text}`);
    set(state, "error", `连接断开：${text}`);
    retryLater(id, state, gen);
  }

  async function saveTools(row: Row, tools: McpToolInfo[]) {
    const list = tools.map((t) => ({
      name: t.name,
      ...(t.description && { description: t.description }),
    }));
    if (JSON.stringify(list) === JSON.stringify(row.tools)) return;
    await db.update(connections).set({ tools: list }).where(eq(connections.id, row.id));
  }

  async function secretValues(id: string): Promise<Map<string, string>> {
    const rows = await db
      .select({ name: connectionSecrets.name, value: connectionSecrets.value })
      .from(connectionSecrets)
      .where(eq(connectionSecrets.connectionId, id));
    return new Map(rows.map((r) => [r.name, r.value]));
  }

  /**
   * 按库里现在的设置（重新）去连一条连接，等到有结果。停用的断开，缺凭证的断开并标成等待凭证。
   * 连接已经被删时断开并从进程里去掉，返回 `undefined`。
   */
  async function connect(id: string): Promise<Outcome | undefined> {
    const state = stateOf(id);
    const gen = ++state.gen;
    drop(state);
    const [row] = await db.select().from(connections).where(eq(connections.id, id));
    if (state.gen !== gen) return outcomeOf(state);
    if (!row) {
      live.delete(id);
      changed();
      return undefined;
    }
    if (!row.enabled) {
      set(state, "disabled");
      return outcomeOf(state);
    }
    const secrets = await secretValues(id);
    if (state.gen !== gen) return outcomeOf(state);
    const missing = secretRefs(rowValues(row)).filter((name) => !secrets.has(name));
    if (missing.length > 0) {
      set(state, "waiting", undefined, missing);
      return outcomeOf(state);
    }
    const hidden = new Set<string>();
    let values: Record<string, string>;
    try {
      values = Object.fromEntries(
        Object.entries(rowValues(row)).map(([k, v]) => [
          k,
          expand(v, secrets, env, hidden, reserved),
        ]),
      );
    } catch (error) {
      set(state, "error", (error as Error).message);
      return outcomeOf(state);
    }
    state.hidden = hidden;
    state.name = row.name;
    set(state, "connecting");
    try {
      const options = {
        timeoutMs: CONNECT_TIMEOUT_MS,
        onClose: (reason: string) => lost(id, gen, reason),
        onToolsChanged: () => void refreshTools(id, gen),
      };
      const client =
        row.transport === "http"
          ? await connectHttp(row.url ?? "", values, options)
          : await connectStdio(
              row.command ?? "",
              row.args,
              { PATH: env.PATH ?? "/usr/bin:/bin", HOME: env.HOME ?? "/", ...values },
              options,
            );
      if (state.gen !== gen || stopped) {
        await client.close();
        return outcomeOf(state);
      }
      state.client = client;
      state.tools = client.tools;
      state.attempt = 0;
      if (row.transport === "http") {
        state.ping = setInterval(() => {
          client.ping(PING_TIMEOUT_MS).catch((error: Error) => lost(id, gen, error.message));
        }, PING_INTERVAL_MS);
        state.ping.unref();
      }
      await saveTools(row, client.tools).catch((error: unknown) =>
        console.error(`保存连接 ${row.name} 的工具清单失败：`, error),
      );
      console.log(`连接 ${row.name} 已连上，提供 ${client.tools.length} 个工具`);
      set(state, "connected");
    } catch (error) {
      if (state.gen !== gen) return outcomeOf(state);
      const reason = scrub((error as Error).message, hidden);
      console.log(`连接 ${row.name} 连不上：${reason}`);
      if (error instanceof McpAuthError) {
        set(state, "error", `${reason}。凭证不对或已失效，不再自动重连：换了凭证或设置后再连`);
        return outcomeOf(state);
      }
      set(state, "error", reason);
      // 服务返回重定向这类要改了地址才有用的，不重试，等设置变了再连。
      if (!(error instanceof McpSettingsError)) retryLater(id, state, gen);
    }
    return outcomeOf(state);
  }

  function outcomeOf(state: Live): Outcome {
    return {
      status: state.status,
      tools: state.tools.length,
      missing: state.missing,
      ...(state.error && { error: state.error }),
    };
  }

  async function refreshTools(id: string, gen: number) {
    const state = live.get(id);
    if (!state?.client || state.gen !== gen) return;
    try {
      state.tools = await state.client.listTools();
      const [row] = await db.select().from(connections).where(eq(connections.id, id));
      if (row) await saveTools(row, state.tools);
      changed();
    } catch (error) {
      console.error(`刷新连接 ${id} 的工具清单失败：`, scrub(String(error), state.hidden));
    }
  }

  // ---- 凭证卡片 ----

  type Card = { chatId: string; messageId: string; botId: string; createdAt: number };

  /**
   * 改一条连接的凭证卡片：`match` 选中的那些换成 `change` 的结果，执行中的回复经 hub 改，入库的直接改库并发 `part` 事件。
   * @returns 改过的卡片在哪（按消息的先后）
   */
  async function updateCards(
    connectionId: string,
    match: (part: SecretPart) => boolean,
    change: (part: SecretPart) => SecretPart,
  ): Promise<Card[]> {
    const touched: Card[] = [];
    const running = hub.running().map((job) => job.id);
    const runningRows = running.length
      ? await db
          .select({
            id: messages.id,
            chatId: messages.channelId,
            runId: messages.runId,
            authorId: messages.authorId,
            createdAt: messages.createdAt,
          })
          .from(messages)
          .where(inArray(messages.runId, running))
      : [];
    for (const row of runningRows) {
      const job = row.runId ? hub.job(row.runId) : undefined;
      if (!job) continue;
      job.parts.forEach((part, index) => {
        if (part.kind !== "secret" || part.connectionId !== connectionId || !match(part)) return;
        hub.replacePart(job.id, index, change(part));
        touched.push({
          chatId: row.chatId,
          messageId: row.id,
          botId: row.authorId,
          createdAt: row.createdAt.getTime(),
        });
      });
    }
    await deps.settled?.();
    const stillRunning = new Set(hub.running().map((job) => job.id));
    const rows = await db
      .select()
      .from(messages)
      .where(sql`${messages.parts} @> ${JSON.stringify([{ kind: "secret", connectionId }])}::jsonb`)
      .orderBy(asc(messages.createdAt));
    for (const row of rows) {
      if (row.runId && stillRunning.has(row.runId)) continue;
      const updates: { index: number; part: Part }[] = [];
      const parts = row.parts.map((part, index) => {
        if (part.kind !== "secret" || part.connectionId !== connectionId || !match(part))
          return part;
        const next = change(part);
        updates.push({ index, part: next });
        return next;
      });
      if (updates.length === 0) continue;
      await db.update(messages).set({ parts }).where(eq(messages.id, row.id));
      for (const { index, part } of updates) {
        events.publish({ type: "part", chatId: row.channelId, messageId: row.id, index, part });
        touched.push({
          chatId: row.channelId,
          messageId: row.id,
          botId: row.authorId,
          createdAt: row.createdAt.getTime(),
        });
      }
    }
    return touched.toSorted((a, b) => a.createdAt - b.createdAt);
  }

  // 把这条连接还在等的卡片改成「不再需要」。`names` 不给时是全部。
  const voidCards = (connectionId: string, names?: string[]) =>
    updateCards(
      connectionId,
      (part) => part.state === "waiting" && (!names || names.includes(part.name)),
      ({ filledBy: _by, filledAt: _at, ...part }) => ({ ...part, state: "void" }),
    );

  function addCard(source: CallSource, row: Row, name: string, hint?: string) {
    const part: SecretPart = {
      kind: "secret",
      connectionId: row.id,
      connection: row.name,
      name,
      ...(hint?.trim() && { hint: hint.trim().slice(0, HINT_MAX) }),
      state: "waiting",
    };
    hub.appendPart(source.jobId, part);
  }

  // 每条连接最近那张还在等的卡片：执行中的回复优先（它们最新），再看库里的。
  async function waitingCards(): Promise<Map<string, { chatId: string; messageId: string }>> {
    const found = new Map<string, { chatId: string; messageId: string }>();
    const running = hub.running().map((job) => job.id);
    if (running.length) {
      const rows = await db
        .select({ id: messages.id, chatId: messages.channelId, runId: messages.runId })
        .from(messages)
        .where(inArray(messages.runId, running))
        .orderBy(desc(messages.createdAt));
      for (const row of rows)
        for (const part of (row.runId && hub.job(row.runId)?.parts) || [])
          if (part.kind === "secret" && part.state === "waiting" && !found.has(part.connectionId))
            found.set(part.connectionId, { chatId: row.chatId, messageId: row.id });
    }
    const rows = await db
      .select({ id: messages.id, chatId: messages.channelId, parts: messages.parts })
      .from(messages)
      .where(
        sql`${messages.parts} @> ${JSON.stringify([{ kind: "secret", state: "waiting" }])}::jsonb`,
      )
      .orderBy(desc(messages.createdAt))
      .limit(200);
    for (const row of rows)
      for (const part of row.parts.toReversed())
        if (part.kind === "secret" && part.state === "waiting" && !found.has(part.connectionId))
          found.set(part.connectionId, { chatId: row.chatId, messageId: row.id });
    return found;
  }

  // ---- `mcp` 工具 ----

  // 这个 Bot 能操作的、叫这个名字的连接：`owner` 不写时先找它自己的，再找团队的。
  async function find(botId: string, rawName: string, owner?: OwnerArg): Promise<Row> {
    const name = rawName.trim();
    const rows = await db
      .select()
      .from(connections)
      .where(
        and(
          eq(connections.name, name),
          or(isNull(connections.ownerBotId), eq(connections.ownerBotId, botId)),
        ),
      );
    const own = rows.find((r) => r.ownerBotId === botId);
    const team = rows.find((r) => r.ownerBotId === null);
    const row = owner === "bot" ? own : owner === "team" ? team : (own ?? team);
    if (!row)
      throw new Error(
        `没有${owner === "team" ? "团队共享的" : owner === "bot" ? "你自己的" : ""}连接 ${name}，用 list 看你能用的连接`,
      );
    return row;
  }

  async function filledNames(id: string): Promise<Set<string>> {
    const rows = await db
      .select({ name: connectionSecrets.name })
      .from(connectionSecrets)
      .where(eq(connectionSecrets.connectionId, id));
    return new Set(rows.map((r) => r.name));
  }

  // 改动成功之后的工具结果：去连的结果，加上这次任务现在能用的工具清单（runner 随结果换上）。
  async function changedReply(
    source: CallSource,
    row: Row,
    action: "add" | "update" | "enable" | "disable" | "remove",
    text: string,
  ): Promise<CallReply> {
    const mcpTools = await jobTools(source.botId);
    const ours = mcpTools.filter((t) => t.connectionId === row.id).map((t) => t.name);
    const usable = ours.length ? `\n这次任务里现在就可以调用它的工具：${ours.join("、")}。` : "";
    return {
      content: text + usable,
      connection: { action, name: row.name, owner: ownerOf(row) },
      mcpTools,
    };
  }

  // 本机命令类型的连接是在 server 那台机器上起进程。别的机器上的 Bot 本来碰不到 server 那台机器，
  // 所以只让在主机上干活的 Bot 添加和改它的命令：主机 Bot 本来就能在那台机器上执行任何命令，没有多给它什么。
  async function requireHostForCommand(source: CallSource, kind: "http" | "stdio"): Promise<void> {
    if (kind !== "stdio") return;
    const [machine] = await db
      .select({ isHost: machines.isHost })
      .from(machines)
      .where(eq(machines.id, source.machineId));
    if (machine?.isHost) return;
    throw new Error(
      "本机命令类型的连接是在 server 那台机器上运行命令，只有在主机上干活的 Bot 能添加和修改。" +
        "请成员到主机上的 Bot 的对话里让它来加（要给所有 Bot 用就加成团队共享的）。远程（HTTP）类型的连接你可以自己加。",
    );
  }

  async function add(
    source: CallSource,
    args: Extract<McpArgs, { action: "add" }>,
  ): Promise<CallReply> {
    const name = checkName(args.name);
    const transport = checkTransport(args.transport);
    await requireHostForCommand(source, transport.kind);
    const refs = secretRefs(transport.kind === "http" ? transport.headers! : transport.env!);
    checkHints(args.secretHints, refs);
    const ownerBotId = args.owner === "team" ? null : source.botId;
    const [row] = await db
      .insert(connections)
      .values({ ownerBotId, name, ...transportColumns(transport), updatedBy: source.botId })
      .returning()
      .catch((error: unknown) => uniqueViolation(error, name, ownerBotId));
    changed();
    for (const secret of refs) addCard(source, row!, secret, args.secretHints?.[secret]);
    const outcome = (await connect(row!.id))!;
    return changedReply(
      source,
      row!,
      "add",
      `已添加${ownerWord(row!)}连接 ${name}。${describe(name, outcome)}`,
    );
  }

  async function update(
    source: CallSource,
    args: Extract<McpArgs, { action: "update" }>,
  ): Promise<CallReply> {
    const row = await find(source.botId, args.name, args.owner);
    if (!args.transport && !args.rename)
      throw new Error("update 至少要改 transport 或 rename 中的一项");
    const name = args.rename ? checkName(args.rename) : row.name;
    const transport = args.transport ? checkTransport(args.transport) : undefined;
    if (transport) await requireHostForCommand(source, transport.kind);
    const before = secretRefs(rowValues(row));
    const after = transport
      ? secretRefs(transport.kind === "http" ? transport.headers! : transport.env!)
      : before;
    checkHints(args.secretHints, after);
    const [updated] = await db
      .update(connections)
      .set({
        name,
        ...(transport && transportColumns(transport)),
        updatedBy: source.botId,
        updatedAt: new Date(),
      })
      .where(eq(connections.id, row.id))
      .returning()
      .catch((error: unknown) => uniqueViolation(error, name, row.ownerBotId));
    const dropped = before.filter((n) => !after.includes(n));
    if (dropped.length) {
      await db
        .delete(connectionSecrets)
        .where(
          and(eq(connectionSecrets.connectionId, row.id), inArray(connectionSecrets.name, dropped)),
        );
      await voidCards(row.id, dropped);
    }
    const filled = await filledNames(row.id);
    for (const secret of after.filter((n) => !before.includes(n) && !filled.has(n)))
      addCard(source, updated!, secret, args.secretHints?.[secret]);
    changed();
    const outcome = transport ? (await connect(row.id))! : outcomeOf(stateOf(row.id));
    const renamed = name !== row.name ? `，改名为 ${name}` : "";
    return changedReply(
      source,
      updated!,
      "update",
      `已修改连接 ${row.name}${renamed}。${describe(name, outcome)}`,
    );
  }

  async function remove(source: CallSource, rawName: string, owner?: OwnerArg): Promise<CallReply> {
    const row = await find(source.botId, rawName, owner);
    await db.delete(connections).where(eq(connections.id, row.id));
    const state = live.get(row.id);
    if (state) {
      state.gen += 1;
      drop(state);
      live.delete(row.id);
    }
    await voidCards(row.id);
    changed();
    return changedReply(
      source,
      row,
      "remove",
      `已删除${ownerWord(row)}连接 ${row.name}，它的凭证也一起删了。`,
    );
  }

  async function setEnabled(
    source: CallSource,
    rawName: string,
    owner: OwnerArg | undefined,
    enabled: boolean,
  ) {
    const row = await find(source.botId, rawName, owner);
    const [updated] = await db
      .update(connections)
      .set({ enabled, updatedBy: source.botId, updatedAt: new Date() })
      .where(eq(connections.id, row.id))
      .returning();
    const outcome = (await connect(row.id))!;
    return changedReply(
      source,
      updated!,
      enabled ? "enable" : "disable",
      enabled
        ? `已启用连接 ${row.name}。${describe(row.name, outcome)}`
        : `已停用连接 ${row.name}，它的工具不再交给你。`,
    );
  }

  async function reconnect(
    source: CallSource,
    rawName: string,
    owner?: OwnerArg,
  ): Promise<CallReply> {
    const row = await find(source.botId, rawName, owner);
    if (!row.enabled) throw new Error(`连接 ${row.name} 已停用，先用 enable 启用`);
    const outcome = (await connect(row.id))!;
    const mcpTools = await jobTools(source.botId);
    return { content: `已重新连接 ${row.name}。${describe(row.name, outcome)}`, mcpTools };
  }

  async function requestSecret(
    source: CallSource,
    args: Extract<McpArgs, { action: "request_secret" }>,
  ): Promise<string> {
    const row = await find(source.botId, args.name, args.owner);
    const secret = args.secret.trim();
    if (!secretRefs(rowValues(row)).includes(secret))
      throw new Error(
        `连接 ${row.name} 的设置里没有引用 \${secret:${secret}}，先用 update 把它写进请求头或环境变量`,
      );
    if ((args.hint?.length ?? 0) > HINT_MAX) throw new Error(`hint 最多 ${HINT_MAX} 个字符`);
    addCard(source, row, secret, args.hint);
    return `已经在你的回复里放了一张凭证卡片（${row.name} 的 ${secret}）。成员填好后新值会替换旧值，server 随即重新连接，结果会出现在对话里。不要让成员把值发在对话里。`;
  }

  async function listText(botId: string): Promise<string> {
    const rows = await db
      .select()
      .from(connections)
      .where(or(isNull(connections.ownerBotId), eq(connections.ownerBotId, botId)))
      .orderBy(byBytes(connections.name));
    if (rows.length === 0) return "你还没有能用的连接。";
    const filled = await db
      .select({ connectionId: connectionSecrets.connectionId, name: connectionSecrets.name })
      .from(connectionSecrets)
      .where(
        inArray(
          connectionSecrets.connectionId,
          rows.map((r) => r.id),
        ),
      );
    const ownNames = new Set(rows.filter((r) => r.ownerBotId !== null).map((r) => r.name));
    return rows
      .map((row) => {
        const status = statusOf(
          row,
          filled.filter((f) => f.connectionId === row.id).map((f) => f.name),
        );
        const lines = [
          `- ${row.name}（${ownerWord(row)}，${row.transport === "http" ? "远程" : "本机命令"}）`,
        ];
        if (row.ownerBotId === null && ownNames.has(row.name))
          lines.push("  你自己有一条同名的连接，用的是你自己的那条");
        if (row.transport === "http") {
          lines.push(`  地址：${row.url}`);
          const names = Object.keys(row.headers);
          if (names.length) lines.push(`  请求头：${names.join("、")}（值不显示）`);
        } else {
          lines.push(`  命令：${[row.command, ...row.args].join(" ")}`);
          const names = Object.keys(row.env);
          if (names.length) lines.push(`  环境变量：${names.join("、")}（值不显示）`);
        }
        const refs = secretRefs(rowValues(row));
        if (refs.length) lines.push(`  凭证：${refs.join("、")}`);
        lines.push(`  状态：${statusText(status)}`);
        if (row.tools.length) lines.push(`  工具：${row.tools.map((t) => t.name).join("、")}`);
        return lines.join("\n");
      })
      .join("\n");
  }

  function statusOf(
    row: Row,
    filled: string[],
  ): { status: ConnectionStatus; error?: string; missing: string[] } {
    if (!row.enabled) return { status: "disabled", missing: [] };
    const missing = secretRefs(rowValues(row)).filter((n) => !filled.includes(n));
    if (missing.length) return { status: "waiting", missing };
    const state = live.get(row.id);
    if (!state || state.status === "waiting" || state.status === "disabled")
      return { status: "connecting", missing: [] };
    return { status: state.status, ...(state.error && { error: state.error }), missing: [] };
  }

  // ---- 任务的工具清单 ----

  async function jobTools(botId: string): Promise<JobMcpTool[]> {
    const rows = await db
      .select()
      .from(connections)
      .where(
        and(
          eq(connections.enabled, true),
          or(isNull(connections.ownerBotId), eq(connections.ownerBotId, botId)),
        ),
      )
      .orderBy(byBytes(connections.name));
    const own = new Set(rows.filter((r) => r.ownerBotId !== null).map((r) => r.name));
    const picked = rows.filter((r) => r.ownerBotId !== null || !own.has(r.name));
    const entries: { row: Row; tool: McpToolInfo }[] = [];
    for (const row of picked) {
      const state = live.get(row.id);
      if (state?.status !== "connected" || !state.client) continue;
      for (const tool of state.tools) entries.push({ row, tool });
    }
    const names = modelNames(
      entries.map(({ row, tool }) => ({ connection: row.name, tool: tool.name })),
    );
    return entries.map(({ row, tool }, i) => ({
      name: names[i]!,
      connectionId: row.id,
      description: tool.description ?? "",
      parameters: tool.inputSchema,
      connection: row.name,
      tool: tool.name,
    }));
  }

  const api = {
    /** server 启动时调用一次：去连库里全部启用的连接，不等结果。 */
    async start(): Promise<void> {
      const rows = await db
        .select({ id: connections.id })
        .from(connections)
        .where(eq(connections.enabled, true));
      for (const { id } of rows) void connect(id);
    },

    /** 断开全部连接、结束本机命令的进程，之后不再重连。进程退出前、测试结束时调用。 */
    async close(): Promise<void> {
      stopped = true;
      const closing: Promise<void>[] = [];
      for (const state of live.values()) {
        state.gen += 1;
        clearTimers(state);
        if (state.client) closing.push(state.client.close().catch(() => {}));
        state.client = undefined;
      }
      await Promise.all(closing);
    },

    /**
     * Bot 的 `mcp` 工具（`call`）。
     * @throws 名称不合规、找不到、重名、设置写错时抛错，原因给模型看
     */
    async handle(source: CallSource, args: McpArgs): Promise<string | CallReply> {
      if (args.action === "add") return add(source, args);
      if (args.action === "update") return update(source, args);
      if (args.action === "remove") return remove(source, args.name, args.owner);
      if (args.action === "enable" || args.action === "disable")
        return setEnabled(source, args.name, args.owner, args.action === "enable");
      if (args.action === "reconnect") return reconnect(source, args.name, args.owner);
      if (args.action === "request_secret") return requestSecret(source, args);
      return listText(source.botId);
    },

    /**
     * 调用连接提供的一个工具（`mcp_tool` 的 `call`）：按这次任务的工具清单找到是哪条连接的哪个工具，由 server 去调。
     * @throws 这次任务没有这个工具、连接没连上、超时、服务报告出错时抛错，原因给模型看（凭证已抹掉）
     */
    async callTool(source: CallSource, args: McpToolArgs): Promise<CallReply> {
      const tool = hub.job(source.jobId)?.mcpTools.get(args.name);
      if (!tool) throw new Error(`这次任务里没有工具 ${args.name}`);
      const state = live.get(tool.connectionId);
      const client = state?.client;
      if (!state || !client || state.status !== "connected")
        throw new Error(
          `连接 ${tool.connection} 现在没有连上（${state ? statusText({ ...state }) : "已删除"}），用 mcp 的 list 看它的状态`,
        );
      let result: McpCallResult;
      try {
        result = await client.call(tool.tool, args.arguments, TOOL_CALL_TIMEOUT_MS);
      } catch (error) {
        const reason = scrub((error as Error).message, state.hidden);
        if (/^(连不上|MCP 服务的会话已失效)/.test(reason))
          lost(tool.connectionId, state.gen, reason);
        throw new Error(`调用 ${tool.connection} 的 ${tool.tool} 失败：${reason}`, {
          cause: error,
        });
      }
      return toolReply(result, state.hidden);
    },

    /** 这个 Bot 这次任务能用的连接工具，见 `jobMcpTools`。 */
    jobTools,

    /** 全部连接，给 `GET /api/connections`：先团队共享的，再按 Bot 新建的先后，同一归属内按名称排。不读凭证的值。 */
    async list(): Promise<Connection[]> {
      const rows = await db
        .select({ row: connections })
        .from(connections)
        .leftJoin(bots, eq(bots.id, connections.ownerBotId))
        .orderBy(
          sql`${connections.ownerBotId} is not null`,
          asc(bots.createdAt),
          asc(connections.ownerBotId),
          byBytes(connections.name),
        );
      const secrets = await db
        .select({
          connectionId: connectionSecrets.connectionId,
          name: connectionSecrets.name,
          filledBy: connectionSecrets.filledBy,
          filledAt: connectionSecrets.filledAt,
        })
        .from(connectionSecrets);
      const cards = await waitingCards();
      return rows.map(({ row }) => {
        const mine = secrets.filter((s) => s.connectionId === row.id);
        const status = statusOf(
          row,
          mine.map((s) => s.name),
        );
        const names = modelNames(row.tools.map((t) => ({ connection: row.name, tool: t.name })));
        const card = status.status === "waiting" ? cards.get(row.id) : undefined;
        return {
          id: row.id,
          name: row.name,
          owner: ownerOf(row),
          transport: transportOf(row),
          enabled: row.enabled,
          status: status.status,
          ...(status.status === "error" && status.error && { error: status.error }),
          secrets: secretRefs(rowValues(row)).map((name) => {
            const s = mine.find((m) => m.name === name);
            return s
              ? {
                  name,
                  filled: true,
                  ...(s.filledBy && { filledBy: s.filledBy }),
                  filledAt: s.filledAt.getTime(),
                }
              : { name, filled: false };
          }),
          tools: row.tools.map((t, i) => ({
            name: t.name,
            ...(t.description && { description: t.description }),
            modelName: names[i]!,
          })),
          ...(card && { card }),
          updatedAt: row.updatedAt.getTime(),
        };
      });
    },

    /**
     * 成员填一条凭证：存下（已经填过的换成新的），把同一条凭证还在等的卡片都改成已填写，然后在后台去连，
     * 连的结果以 Bot 的名义发在最近那张卡片所在的对话里（`secret-filled`），不唤醒 Bot。
     * @returns `missing` 是没有这条连接，`unreferenced` 是它的设置里没有引用这个名称
     */
    async fillSecret(
      connectionId: string,
      name: string,
      value: string,
      memberId: string,
    ): Promise<"ok" | "missing" | "unreferenced"> {
      const [row] = await db.select().from(connections).where(eq(connections.id, connectionId));
      if (!row) return "missing";
      if (!secretRefs(rowValues(row)).includes(name)) return "unreferenced";
      const filledAt = new Date();
      await db
        .insert(connectionSecrets)
        .values({ connectionId, name, value, filledBy: memberId, filledAt })
        .onConflictDoUpdate({
          target: [connectionSecrets.connectionId, connectionSecrets.name],
          set: { value, filledBy: memberId, filledAt },
        });
      const touched = await updateCards(
        connectionId,
        (part) => part.name === name && part.state === "waiting",
        (part) => ({ ...part, state: "filled", filledBy: memberId, filledAt: filledAt.getTime() }),
      );
      changed();
      const where = touched.at(-1) ?? (await latestCard(connectionId, name));
      void connect(connectionId)
        .then(async (outcome) => {
          if (!where || !outcome) return;
          const result: Extract<Part, { kind: "secret-filled" }>["result"] =
            outcome.status === "connected"
              ? { ok: true, tools: outcome.tools }
              : {
                  ok: false,
                  error:
                    outcome.status === "waiting"
                      ? `还缺凭证 ${outcome.missing.join("、")}`
                      : outcome.status === "disabled"
                        ? "连接已停用"
                        : (outcome.error ?? "原因不明"),
                };
          await say(where.chatId, where.botId, {
            kind: "secret-filled",
            memberId,
            connectionId,
            connection: row.name,
            name,
            result,
          });
        })
        .catch((error: unknown) => console.error("填写凭证后去连出错：", error));
      return "ok";
    },

    /** 删除 Bot 之后调用：断开已经不在库里的连接（被级联删掉的），把它们还在等的卡片改成不再需要。 */
    async prune(): Promise<void> {
      const rows = await db.select({ id: connections.id }).from(connections);
      const ids = new Set(rows.map((r) => r.id));
      let any = false;
      for (const [id, state] of live) {
        if (ids.has(id)) continue;
        any = true;
        state.gen += 1;
        drop(state);
        live.delete(id);
        await voidCards(id);
      }
      if (any) changed();
    },
  };

  // 最近一张这条凭证的卡片（不管状态），填凭证时没有还在等的卡片就发到它所在的对话里。
  async function latestCard(connectionId: string, name: string): Promise<Card | undefined> {
    const [row] = await db
      .select()
      .from(messages)
      .where(
        sql`${messages.parts} @> ${JSON.stringify([{ kind: "secret", connectionId, name }])}::jsonb`,
      )
      .orderBy(desc(messages.createdAt))
      .limit(1);
    return (
      row && {
        chatId: row.channelId,
        messageId: row.id,
        botId: row.authorId,
        createdAt: row.createdAt.getTime(),
      }
    );
  }

  // 替 Bot 发一条只有一段的消息（`secret-filled`）。
  async function say(chatId: string, botId: string, part: Part) {
    const [row] = await db
      .insert(messages)
      .values({ channelId: chatId, authorKind: "bot", authorId: botId, parts: [part] })
      .returning();
    const message: Message = {
      id: row!.id,
      chatId,
      author: { kind: "bot", id: botId },
      createdAt: row!.createdAt.getTime(),
      parts: [part],
    };
    events.publish({ type: "message", message });
  }

  registry.set(db, api);
  return api;
}

/**
 * 这个 Bot 这次任务能用的连接工具，放进 `job.mcpTools`：团队共享的加它自己的、已连上的连接提供的工具，同名的连接只留它自己的。
 * 工具名按 `@minibot/protocol` 的 `mcpToolName` 生成，重名时加短哈希。这个 `db` 上还没有建连接这一层（`createConnections`）时是空的。
 * @param botId 被唤醒的 Bot
 */
export async function jobMcpTools(db: Db, botId: string): Promise<JobMcpTool[]> {
  return (await registry.get(db)?.jobTools(botId)) ?? [];
}
