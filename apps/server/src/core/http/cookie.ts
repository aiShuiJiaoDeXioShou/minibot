/**
 * 登录会话的 cookie：名字、有效期，以及在响应里写上和删掉它。
 * cookie 的值是登录会话的随机串，怎么生成、怎么在数据库里找会话不在这里（账号那边的 `findSession`），它从请求头里取值时也用这里的名字。
 */
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";

/** 登录会话的 cookie 名。 */
export const SESSION_COOKIE = "minibot_session";

/** 登录会话的有效期，毫秒。cookie 的有效期和数据库里会话的过期时间都按它算。 */
export const SESSION_TTL = 30 * 24 * 3600_000;

/**
 * 把登录会话的随机串写进 cookie：HttpOnly（页面脚本读不到）、SameSite=Lax（别的网站发起的 POST 不带它）。
 * 经 HTTPS 访问时加 Secure；server 自己只提供 HTTP，是不是 HTTPS 看反向代理带来的 `X-Forwarded-Proto`。
 */
export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL / 1000,
    secure: c.req.header("x-forwarded-proto") === "https",
  });
}

/** 让浏览器删掉会话 cookie。 */
export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}
