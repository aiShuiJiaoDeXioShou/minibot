/**
 * 把 `settings` 那一行里团队记忆的三列转成接口里的 `TeamMemory`。
 */
import type { TeamMemory } from "@minibot/protocol/api";
import type { TeamMemoryRow } from "./team-memory.repository.ts";

/**
 * 团队记忆的全文、UTF-8 字节数和最后一次改动。从没被 Bot 改过时没有 `updatedAt`、`updatedBy`；改它的 Bot 被删了时只有 `updatedAt`。
 * `Date` 在这里转成毫秒。
 * @param row 还没有 `settings` 那一行时是 `undefined`，按空的团队记忆算
 */
export function presentTeamMemory(row: TeamMemoryRow | undefined): TeamMemory {
  if (!row) return { text: "", size: 0 };
  return {
    text: row.teamMemory,
    size: Buffer.byteLength(row.teamMemory),
    ...(row.teamMemoryUpdatedAt && { updatedAt: row.teamMemoryUpdatedAt.getTime() }),
    ...(row.teamMemoryUpdatedBy !== null && { updatedBy: row.teamMemoryUpdatedBy }),
  };
}
