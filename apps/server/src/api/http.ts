/**
 * 还没迁进 `features/` 的接口文件（`api/` 下）共用的东西：接口的全部依赖 `ApiDeps`，和逐个取字段的校验函数 `text`。
 * 迁完的功能不用这里：routes 只拿到自己的 service，请求体用 `@minibot/protocol/api` 里的 zod schema 校验
 * （`core/http/body.ts` 的 `parseBody`）。全部功能迁完后删掉这个文件。
 *
 * 旧接口文件的写法：
 * - 接口要用的东西（数据库、hub、模型、往网页发事件……）都在 `ApiDeps` 这一个对象里：`app.ts` 的 `assemble` 建一次，
 *   经 `createApi` 原样传给每个资源的函数，各自解构出要用的那几项。要加一项依赖：在 `ApiDeps` 里加一个字段并写清楚是什么，
 *   在 `assemble` 里填上（`main.ts` 和测试都经它装配）。接口文件不自己建连接、不读环境变量。
 * - 出错时 `throw new HttpError(状态码, "一句中文原因")`（`core/http/errors.ts`），由 `handleError` 统一转成
 *   `{ "error": "原因" }`。处理函数里不自己拼错误响应。
 * - 请求体来自网络，不可信：处理函数的第一步用 `jsonBody`（`core/http/body.ts`）读出来，再用 `text` 这样的函数逐个取字段，
 *   拼成 `@minibot/protocol/api` 里对应的请求体类型，之后只用这个校验过的值。
 * - 响应体用 `satisfies` 标上 `@minibot/protocol/api` 里的类型，字段和约定对不上时类型检查会报错。
 */
import type { Db } from "#core/db/client.ts";
import { HttpError } from "#core/http/errors.ts";
import type { Hub } from "#core/hub/hub.ts";
import type { Events } from "#core/ws/events.ts";
import type { Connections } from "../connections.ts";
import type { FileStore } from "../files.ts";
import type { Persist } from "../persist.ts";
import type { Routines } from "../routines.ts";
import type { Runs } from "../runs.ts";

/** 接口用到的全部依赖，`app.ts` 的 `createApi` 和 `api/` 下每个资源的函数都收它。 */
export type ApiDeps = {
  /** 数据库。 */
  db: Db;
  /** runner 的连接和执行中的任务：机器是否在线、Bot 是否在执行、停任务、断开机器。 */
  hub: Hub;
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
  /** 环境变量 `MINIBOT_URL` 的值（已去掉结尾的 `/`）：机器和外部系统访问 server 用的地址。没设时是 `undefined`，按请求推断。 */
  serverUrl: string | undefined;
};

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
