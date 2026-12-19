/**
 * 包入口 `@minibot/protocol/api`：网页 ↔ server 的接口约定，包括资源类型、每个 HTTP 接口的请求和响应、`/ws` 上的推送事件。
 * 0.2 的七条功能（D1 ～ D7，见 PRD 6.1 节的分工表）用到的类型、接口和事件也都在这里，各自的注释标了是哪一条。
 * server 和 web 都从这里引用，不各写一份。
 *
 * 一类资源一个文件；HTTP 接口的路径和全部接口通用的约定在 `endpoints.ts`，`/ws` 上的消息在 `ws.ts`。
 * 现在只有类型，没有运行时代码；请求体的校验在 server 的接口里做（`apps/server/src/api/`）。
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
