/**
 * 过渡用，别的组迁完后删除。设置的读取搬到了 `features/settings/settings.service.ts`；
 * 还没迁进 `features/` 的 `runs.ts` 还从这里引用 `readSettings`。
 */
export { readSettings } from "#features/settings/settings.service.ts";
