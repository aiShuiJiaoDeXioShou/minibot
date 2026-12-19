/**
 * 连接（MCP，D5）的规则和写法，都是纯函数，不碰数据库：名称和设置的检查，值里 `${secret:NAME}`、`${env:NAME}` 的引用、
 * 展开和抹掉，以及状态在给模型看的文字里怎么说。service、pool、presenter 和 tool 都用。
 *
 * 几个不明显的选择：
 * - 值的三种写法（`${secret:NAME}`、`${env:NAME}`、直接写的值）存原文，只在去连的那一刻展开（`expand`）。展开出来的凭证和环境变量的值
 *   记下来，MCP 服务的报错、工具结果交给模型或网页、写进日志之前都先把它们抹成 `***`（`scrub`）。
 * - `${env:…}` 不能取 server 自己的配置（`SERVER_ENV`）和模型凭证：连接的地址由 Bot 定，Bot 又可能被网页、文件里的内容诱导，
 *   否则一条请求头就能把它们发到任意地址。
 * - 检查不过时抛 `AppError("invalid", …)`，原因写明违反了哪条，给模型看。
 */
import type { McpTransportArgs } from "@minibot/protocol";
import type { ConnectionStatus } from "@minibot/protocol/api";
import { AppError } from "#core/errors.ts";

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

/** 凭证卡片上的说明（`secretHints`、`request_secret` 的 `hint`）最多几个字符。 */
export const HINT_MAX = 500;

/**
 * 检查连接的名称（规则同技能的 `name`，最多 32 个字符）。
 * @returns 去掉首尾空白后的名称
 * @throws 不合规时抛 `AppError("invalid", …)`，原因写明违反了哪条，给模型看
 */
export function checkName(name: string): string {
  const value = name.trim();
  if (value.length > CONNECTION_NAME_MAX)
    throw new AppError("invalid", `连接的名称最多 ${CONNECTION_NAME_MAX} 个字符：${value}`);
  if (!NAME_RULE.test(value))
    throw new AppError(
      "invalid",
      `连接的名称只能用小写字母、数字和连字符，不能以连字符开头或结尾，也不能有连续的连字符：${value}`,
    );
  return value;
}

// 一个值里的 `${…}` 写法是否合规，合规时返回它引用的凭证名称。
function checkValue(value: string, where: string): string[] {
  if (value.length > VALUE_MAX)
    throw new AppError("invalid", `${where} 的值超过 ${VALUE_MAX} 个字符`);
  if (/[\r\n\0]/.test(value)) throw new AppError("invalid", `${where} 的值里不能有换行`);
  const secrets: string[] = [];
  for (const [, kind, name] of value.matchAll(PLACEHOLDER)) {
    if (!REF_NAME.test(name!))
      throw new AppError(
        "invalid",
        `${where} 里的 \${${kind}:${name}} 写得不对：名称只能用大写字母、数字和下划线，以字母开头，最多 64 个字符`,
      );
    if (kind === "secret") secrets.push(name!);
  }
  const rest = value.replace(PLACEHOLDER, "");
  if (/\$\{(secret|env)(:|\b)/.test(rest))
    throw new AppError("invalid", `${where} 里的 \${secret:…} 或 \${env:…} 没有写完整`);
  return secrets;
}

/**
 * 检查并整理 Bot 写的连接设置：地址、请求头、命令、参数、环境变量。值只检查 `${…}` 的写法，不展开。
 * @returns 整理过的设置（去掉地址和命令两端的空白，缺的字段补成空的）
 * @throws 不合规时抛 `AppError("invalid", …)`，原因给模型看
 */
export function checkTransport(t: McpTransportArgs): McpTransportArgs {
  if (t.kind === "http") {
    const url = t.url.trim();
    if (url.includes("${"))
      throw new AppError(
        "invalid",
        "地址里不能写 ${…}：凭证放在请求头里，如 Authorization: Bearer ${secret:TOKEN}",
      );
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol))
      throw new AppError("invalid", `地址要是 http:// 或 https:// 开头的完整地址：${url}`);
    const headers = t.headers ?? {};
    if (Object.keys(headers).length > ENTRIES_MAX)
      throw new AppError("invalid", `请求头最多 ${ENTRIES_MAX} 个`);
    for (const [name, value] of Object.entries(headers)) {
      if (!HEADER_NAME.test(name)) throw new AppError("invalid", `请求头的名称不对：${name}`);
      checkValue(value, `请求头 ${name}`);
    }
    return { kind: "http", url, headers };
  }
  const command = t.command.trim();
  if (command.length > 1000 || command.includes("\0"))
    throw new AppError("invalid", "命令太长或含有非法字符");
  if (command.includes("${"))
    throw new AppError("invalid", "命令里不能写 ${…}：凭证放在环境变量里");
  const args = t.args ?? [];
  if (args.length > 100) throw new AppError("invalid", "参数最多 100 个");
  for (const arg of args) {
    if (arg.length > VALUE_MAX || arg.includes("\0"))
      throw new AppError("invalid", "参数太长或含有非法字符");
    if (/\$\{(secret|env):/.test(arg))
      throw new AppError("invalid", "参数里不能写 ${secret:…}、${env:…}：凭证放在环境变量里");
  }
  const env = t.env ?? {};
  if (Object.keys(env).length > ENTRIES_MAX)
    throw new AppError("invalid", `环境变量最多 ${ENTRIES_MAX} 个`);
  for (const [name, value] of Object.entries(env)) {
    if (!ENV_NAME.test(name)) throw new AppError("invalid", `环境变量的名称不对：${name}`);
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

/** 一条连接的设置里会引用凭证和环境变量的那些值：远程的是请求头，本机命令的是环境变量。 */
export const settingValues = (row: {
  transport: "http" | "stdio";
  headers: Record<string, string>;
  env: Record<string, string>;
}): Record<string, string> => (row.transport === "http" ? row.headers : row.env);

/**
 * 检查 `secretHints`：说明的凭证要在设置里以 `${secret:…}` 引用，每条不超过 `HINT_MAX` 个字符。
 * @param refs 设置里引用到的凭证名称
 * @throws 不合规时抛 `AppError("invalid", …)`，原因给模型看
 */
export function checkHints(hints: Record<string, string> | undefined, refs: string[]): void {
  for (const [name, hint] of Object.entries(hints ?? {})) {
    if (!refs.includes(name))
      throw new AppError(
        "invalid",
        `secretHints 里的 ${name} 没有在设置里以 \${secret:${name}} 引用`,
      );
    if (hint.length > HINT_MAX)
      throw new AppError("invalid", `secretHints 里每条说明最多 ${HINT_MAX} 个字符`);
  }
}

// server 自己的配置：数据库地址和 PostgreSQL 客户端读的变量、`MINIBOT_` 开头的（加入密钥、数据目录等）。
const SERVER_ENV = /^(?:DATABASE_URL|PG[A-Z]+|MINIBOT_[A-Z0-9_]*)$/;

/**
 * 把值里的 `${secret:NAME}`、`${env:NAME}` 换成真正的值。
 * @param hidden 换进去的值都加进这里，之后用来抹掉报错里的凭证
 * @param reserved 另外不许 `${env:…}` 取的变量名：server 读模型凭证用的那些（`core/llm/llm.ts` 的 `credentialEnvNames`）
 * @throws 凭证没填、环境变量不存在、引用的是 server 自己用的变量时抛 `AppError("invalid", …)`（调用方先确认凭证都填了）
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
      throw new AppError(
        "invalid",
        `环境变量 ${name} 是 server 自己用的（数据库、加入密钥、模型凭证），不能给连接用。要成员提供的凭证写成 \${secret:${name}}`,
      );
    const found = kind === "secret" ? secrets.get(name) : env[name];
    if (found === undefined)
      throw new AppError(
        "invalid",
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

/** 一条连接的状态在给模型看的文字里怎么说，如「已连上」「等待凭证（还缺 TOKEN）」「出错：原因」。 */
export function statusText(s: {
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
