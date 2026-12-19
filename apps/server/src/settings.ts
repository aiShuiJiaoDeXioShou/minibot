/**
 * 过渡用，别的组迁完后删除。设置的读取搬到了 `features/settings/settings.service.ts`；
 * 还没迁进 `features/` 的 `runs.ts`、`routines.ts`、`team-memory.ts`、`api/memory.ts` 还从这里引用 `readSettings`、`loadSettings`。
 */
export { loadSettings, readSettings } from "#features/settings/settings.service.ts";
