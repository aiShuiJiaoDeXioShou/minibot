/**
 * 过渡用，别的组迁完后删除。例行任务已经迁到 `features/routines/`，这里只把还没迁的旧文件
 * （`api/http.ts` 的 `ApiDeps`、`api/chats.test.ts`）引用的类型转发过去。
 */
export type { RoutinesService as Routines } from "#features/routines/routines.service.ts";
export type { Clock } from "#features/routines/scheduler.service.ts";
