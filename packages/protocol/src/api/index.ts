/**
 * 包入口 `@minibot/protocol/api`：网页 ↔ server 的接口约定，包括资源类型、每个 HTTP 接口的请求和响应、`/ws` 上的推送事件。
 * 0.2 的七条功能（D1 ～ D7，见 PRD 6.1 节的分工表）用到的类型、接口和事件也都在这里，各自的注释标了是哪一条。
 * server 和 web 都从这里引用，不各写一份。
 *
 * 一类资源一个文件；HTTP 接口的路径和全部接口通用的约定在 `endpoints.ts`，`/ws` 上的消息在 `ws.ts`。
 * 请求体逐个改成 zod schema（类型由 schema 推出），server 校验和网页的表单共用：已经改好的是 Bot 的新建和编辑（`bots.ts`）、
 * 账号（`account.ts`）、设置（`settings.ts`）、发起模型接入（`providers.ts`）、机器改名（`machines.ts`）、
 * 例行任务的启用停用（`routines.ts`）、填凭证（`connections.ts`）。
 * 其余接口的请求体还是类型，校验在 server 还没迁进 `features/` 的接口文件里（`apps/server/src/api/`）。
 * `fields.ts` 是这些 schema 共用的写法，不从这里导出。
 */
export * from "./account.ts";
export * from "./bots.ts";
export * from "./chats.ts";
export * from "./connections.ts";
export * from "./endpoints.ts";
export * from "./files.ts";
export * from "./machines.ts";
export * from "./messages.ts";
export * from "./overview.ts";
export * from "./providers.ts";
export * from "./routines.ts";
export * from "./settings.ts";
export * from "./skills.ts";
export * from "./team-memory.ts";
export * from "./ws.ts";
