/**
 * 看板「成果」（D2）：全团队最近交付的文件，按「今天 / 本周 / 更早」分组，写明是哪个 Bot 交付的，能下载、预览、跳回消息。
 */
import { BoardPlaceholder } from "@/views/board/frame.tsx";

/** 「成果」标签的内容。 */
export function BoardDeliverablesView() {
  // shortcut: D2 接上全团队的成果列表。
  return <BoardPlaceholder />;
}
