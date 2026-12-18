/**
 * D6 团队记忆：`team_memory` 工具（`read`、`append`、`replace`，经 `call` 请 server 执行）。系统提示词里说明团队记忆和 Bot 记忆的区别。
 * 团队记忆的全文仍然由 `job.teamMemory` 带来，写在系统提示词的「团队记忆」一节（`prompt.ts`）。
 */
import type { Feature } from "./features.ts";

/** 团队记忆这条功能。 */
export const teamMemoryFeature: Feature = {
  // shortcut: D6 在这里加上 `team_memory` 工具和系统提示词里的说明。
};
