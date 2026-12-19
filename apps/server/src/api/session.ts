/**
 * 登录状态的接口（PRD A-1、D-4 的第一步）：`GET /session`、`POST /setup`、`POST /login`、`POST /logout`，都不用登录。
 * 建账号时的校验（`parseAccount`）和登录后的响应（`signIn`）也给 `invites.ts` 用。
 *
 * 建好第一个账号后顺带检查要不要建主机 Bot（`host-bot.ts`）：主机 runner 这时一般已经连上了。
 */
import type {
  AccountBody,
  LoginBody,
  Member,
  Ok,
  SessionState,
  SignedIn,
} from "@minibot/protocol/api";
import { count, sql } from "drizzle-orm";
import { Hono } from "hono";
import { checkLogin, createSession, createUser, deleteSession } from "../auth.ts";
import type { Db } from "#core/db/client.ts";
import { ensureHostBot } from "../host-bot.ts";
import { users } from "#core/db/schema/index.ts";
import type { ApiContext, ApiEnv } from "#core/http/env.ts";
import { type ApiDeps, text } from "./http.ts";
import { clearSessionCookie, setSessionCookie } from "#core/http/cookie.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";

// `pg_advisory_xact_lock` 的锁号，只用来让「创建第一个账号」一次只进行一个。数值本身没有含义。
const SETUP_LOCK = 20261214;

/**
 * 校验建账号时填的内容：名称 1～40 个字符，邮箱要有 `@`，密码 8～200 个字符。
 * @throws 任何一项不对时抛 400
 */
export function parseAccount(body: Record<string, unknown>): AccountBody {
  const name = text(body, "name", "名称", { max: 40 });
  const email = text(body, "email", "邮箱", { max: 254 });
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new HttpError(400, "邮箱的格式不对");
  const password = text(body, "password", "密码", { min: 8, max: 200, trim: false });
  return { name, email, password };
}

/** 给成员开一个登录会话并写进 cookie，返回登录成功的响应体。 */
export async function signIn(c: ApiContext, db: Db, member: Member): Promise<SignedIn> {
  setSessionCookie(c, await createSession(db, member.id));
  return { state: "signedIn", member };
}

/** 登录状态的四个接口，挂在 `/api` 下。 */
export function sessionApi({ db, events }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/session", async (c) => {
    const member = c.get("member");
    if (member) return c.json({ state: "signedIn", member } satisfies SessionState);
    const [row] = await db.select({ n: count() }).from(users);
    return c.json({ state: row?.n ? "signedOut" : "setup" } satisfies SessionState);
  });

  api.post("/setup", async (c) => {
    const account = parseAccount(await jsonBody(c));
    const member = await db.transaction(async (tx) => {
      // 两个人同时提交时，后一个要等前一个的事务结束，再看到「已经有账号」。
      await tx.execute(sql`select pg_advisory_xact_lock(${SETUP_LOCK})`);
      const [row] = await tx.select({ n: count() }).from(users);
      if (row?.n) throw new HttpError(409, "已经有账号了，请直接登录");
      return createUser(tx, account);
    });
    if (!member) throw new HttpError(409, "已经有账号了，请直接登录");
    // 账号已经建好了：主机 Bot 这一步出错不能让建账号失败，下次主机 runner 连上时还会再试。
    const created = await ensureHostBot(db).catch((error: unknown) => {
      console.error("建主机 Bot 失败：", error);
      return false;
    });
    if (created) {
      events.publish({ type: "changed", resource: "bots" });
      events.publish({ type: "changed", resource: "chats" });
    }
    return c.json(await signIn(c, db, member));
  });

  api.post("/login", async (c) => {
    const body = await jsonBody(c);
    const login: LoginBody = {
      email: text(body, "email", "邮箱", { max: 254 }),
      password: text(body, "password", "密码", { max: 200, trim: false }),
    };
    const member = await checkLogin(db, login.email, login.password);
    if (!member) throw new HttpError(401, "邮箱或密码不对");
    return c.json(await signIn(c, db, member));
  });

  api.post("/logout", async (c) => {
    await deleteSession(db, c.req.header("cookie"));
    clearSessionCookie(c);
    const sessionId = c.get("sessionId");
    if (sessionId) events.closeSession(sessionId);
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
