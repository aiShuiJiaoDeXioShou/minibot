/**
 * 过渡用，别的组迁完后删除：消息和任务已经搬到 `features/chats/runs.service.ts`（`dispatch`、`onEnded` 等）和
 * `features/chats/finish.service.ts`（`EndedRun`）。还没迁的 `routines.ts`、`api/http.ts` 从这里引用这两个类型。
 */
export type { EndedRun } from "#features/chats/finish.service.ts";
export type { RunsService as Runs } from "#features/chats/runs.service.ts";
