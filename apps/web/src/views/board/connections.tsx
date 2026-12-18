/**
 * 看板「连接」（D5）：列出团队共享的和各个 Bot 自己的连接：名称、类型、状态（已连上 / 等待凭证 / 已停用 / 出错及原因）、提供的工具。
 * 等待凭证的那条能跳到对话里那张卡片。看板上不能填凭证、不能增删改。
 */
import { BoardPlaceholder } from "@/views/board/frame.tsx";

/** 「连接」标签的内容。 */
export function BoardConnectionsView() {
  // shortcut: D5 接上连接列表。
  return <BoardPlaceholder />;
}
