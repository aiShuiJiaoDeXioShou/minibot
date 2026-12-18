/**
 * 看板「概况」（D6）：每个 Bot 一行——所在的机器和状态、现在在做什么、最近一次活动、下一次例行任务、几条例行任务 / 技能 / 连接 / 成果。
 * 点一行进这个 Bot。数据来自 `GET /api/overview`（`Overview`）加 Bot 和机器列表。
 */
import { BoardPlaceholder } from "@/views/board/frame.tsx";

/** 「概况」标签的内容。 */
export function BoardOverviewView() {
  // shortcut: D6 接上每个 Bot 一行的概况。
  return <BoardPlaceholder />;
}
