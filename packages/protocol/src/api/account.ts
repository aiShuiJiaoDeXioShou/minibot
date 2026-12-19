/**
 * 账号：成员、登录状态、注册和登录的请求体、邀请、改密码和重置密码。
 */

/** 团队成员。 */
export type Member = { id: string; name: string; email: string };

/**
 * `GET /api/session` 的响应，三种情况：`setup` 是还没有任何账号，网页进首次访问流程（PRD D-4）；
 * `signedOut` 是没登录；`signedIn` 是已登录，带当前成员。
 */
export type SessionState =
  | { state: "setup" }
  | { state: "signedOut" }
  | { state: "signedIn"; member: Member };

/** 登录成功后的响应：`SessionState` 里已登录的那一种。 */
export type SignedIn = Extract<SessionState, { state: "signedIn" }>;

/** 建账号时填的内容，创建第一个账号和用邀请注册都用它。名称 1～40 个字，密码 8～200 个字符。 */
export type AccountBody = { name: string; email: string; password: string };

/** `POST /api/login` 的请求体。 */
export type LoginBody = { email: string; password: string };

/**
 * 新生成的邀请。链接是 `<网页地址>/invite/<token>`，由网页自己拼。`token` 只在这一次返回，server 不存原文；
 * 一条邀请只能注册一个账号，到 `expiresAt` 之后失效。
 */
export type Invite = { token: string; expiresAt: number };

/** 一条邀请是否还能用。不能用时 `reason` 是可以直接显示的原因（不存在、已经用过、过期）。 */
export type InviteStatus = { valid: true; expiresAt: number } | { valid: false; reason: string };

/** `POST /api/password` 的请求体：现在的密码和新密码。新密码的规则和注册时一样，8～200 个字符。 */
export type ChangePasswordBody = { current: string; password: string };

/**
 * 新生成的重置链接（找回密码）。链接是 `<网页地址>/reset/<token>`，由网页自己拼。`token` 只在这一次返回，server 不存原文；
 * 一条只能用一次，到 `expiresAt`（生成后 24 小时）之后失效；给同一个成员再生成一条时，之前没用过的作废。
 */
export type PasswordReset = { token: string; expiresAt: number };

/**
 * 一条重置链接是否还能用。能用时带上是给哪个成员重置的；不能用时 `reason` 是可以直接显示的原因
 * （不存在、已经用过、过期、被新生成的作废了）。
 */
export type ResetStatus =
  | { valid: true; expiresAt: number; member: Member }
  | { valid: false; reason: string };

/** `POST /api/resets/:token/accept` 的请求体：新密码，8～200 个字符。 */
export type ResetPasswordBody = { password: string };
