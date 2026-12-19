/**
 * 过渡用，别的组迁完后删除。连接（MCP）已经迁到 `features/connections/`，这里只把还没迁的旧文件
 * （`api/http.ts` 的 `ApiDeps`）引用的类型转发过去。
 */
export type { ConnectionsService as Connections } from "#features/connections/connections.service.ts";
