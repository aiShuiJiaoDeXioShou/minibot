/**
 * 模型接入的接口（PRD M-5、M-6）：`GET /providers` 列出 pi 支持的 provider 和各自是否已接入，
 * `POST /providers/:id/login` 开始接入，`POST /providers/:id/logout` 退出。任何成员都可以操作。
 * 这里只做 HTTP 这一层和发事件；和 pi 打交道的部分全在 `core/llm/llm.ts`。
 *
 * - 接入的过程不在 HTTP 响应里：`login` 立即返回，之后的每一步用 `login` 事件只发给发起它的那个登录会话，
 *   网页的回答（`login.answer`）和取消（`login.cancel`）从 `/ws` 来，只认发起者发来的。
 * - 发起接入时这个登录会话要有在线的 `/ws` 连接，否则 409：没有连接时每一步都没有人收。
 *   它的连接全断了（关了网页、登出），它发起的接入就结束；重连之后要重新发起。
 * - 接入成功只发 `changed: providers`，不替团队选默认模型：首次访问流程里有「选默认模型」这一步（PRD D-4），
 *   一个 provider 有几十个模型，选哪个由用户定。
 * - 退出时，这个 provider 不再是已接入、而默认模型是它的模型，就把默认模型清空并发 `changed: settings`。
 *   选了它的模型的 Bot 不改：那是成员给这个 Bot 定的，重新接入后照旧能用；这期间它的任务会失败，原因里写明是模型没有接入。
 */
import type { Ok, Provider, StartLoginBody } from "@minibot/protocol/api";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { createLogins, listProviders } from "#core/llm/llm.ts";
import { settings } from "#core/db/schema/index.ts";
import type { ApiDeps } from "./http.ts";
import type { ApiEnv } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";

// 和 `core/ws/events.ts` 里 `/ws` 消息的 `loginId` 一样的上限。
const LOGIN_ID_MAX = 100;

function parseStart(body: Record<string, unknown>): StartLoginBody {
  const { loginId, method } = body;
  if (typeof loginId !== "string" || loginId.trim() === "" || loginId.length > LOGIN_ID_MAX)
    throw new HttpError(400, "请求体里要有 loginId");
  if (method !== undefined && method !== "apiKey" && method !== "oauth")
    throw new HttpError(400, "method 只能是 apiKey 或 oauth");
  return { loginId, ...(method !== undefined && { method }) };
}

/** 模型接入的三个接口，挂在 `/api` 下。同时接管 `/ws` 上的 `login.answer` 和 `login.cancel`。 */
export function providersApi({ db, models, events }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  const logins = createLogins(models, {
    send: ({ sessionId, loginId, providerId }, step) =>
      events.publishTo(sessionId, { type: "login", loginId, providerId, step }),
    connected: () => events.publish({ type: "changed", resource: "providers" }),
  });
  events.handle("login.answer", (m, from) => logins.answer(from.sessionId, m.loginId, m.value));
  events.handle("login.cancel", (m, from) => logins.cancel(from.sessionId, m.loginId));
  events.onSessionGone((sessionId) => logins.dropSession(sessionId));

  // 全部 provider 的模型加起来有一千多个，响应约 70 KB，压缩后不到十分之一。
  api.get("/providers", compress(), async (c) =>
    c.json((await listProviders(models)) satisfies Provider[]),
  );

  api.post("/providers/:id/login", async (c) => {
    const body = parseStart(await jsonBody(c));
    // 要登录的接口里一定有；写出判断是为了让类型里没有 `undefined`。
    const sessionId = c.get("sessionId");
    if (!sessionId || !events.connected(sessionId))
      throw new HttpError(409, "网页和 server 的实时连接还没有连上，稍后再试");
    const started = logins.start(sessionId, c.req.param("id"), body);
    if (!started.ok) throw new HttpError(started.status, started.reason);
    return c.json({ ok: true } satisfies Ok);
  });

  api.post("/providers/:id/logout", async (c) => {
    const id = c.req.param("id");
    const result = await logins.logout(id);
    if (!result.ok) throw new HttpError(result.status, result.reason);
    if (!result.connected) {
      // provider 的 id 里可能有 `_`、`%`，不用 LIKE。
      const cleared = await db
        .update(settings)
        .set({ defaultModel: null })
        .where(sql`starts_with(${settings.defaultModel}, ${`${id}/`})`)
        .returning({ id: settings.id });
      if (cleared.length > 0) events.publish({ type: "changed", resource: "settings" });
    }
    events.publish({ type: "changed", resource: "providers" });
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
