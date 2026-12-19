/**
 * 团队记忆（D6）：网页只读，由 Bot 用 `team_memory` 工具改。
 */

/**
 * 团队记忆（Markdown 全文），网页只读，由 Bot 用 `team_memory` 工具改（D6）。`size` 是 UTF-8 字节数；
 * `updatedAt`、`updatedBy`（Bot 的 id）是最后一次改动，从没被 Bot 改过时都没有；改它的 Bot 之后被删了时只有 `updatedAt`。
 */
export type TeamMemory = { text: string; size: number; updatedAt?: number; updatedBy?: string };
