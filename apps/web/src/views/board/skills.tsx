/**
 * 看板「技能」（D4）：分两部分列出团队共享的和各个 Bot 自己的技能；点开能看 `SKILL.md`（渲染成 Markdown）、文件清单和单个文本文件的内容。
 * 没有新建、导入、修改、删除、导出的按钮。
 */
import { BoardPlaceholder } from "@/views/board/frame.tsx";

/** 「技能」标签的内容。 */
export function BoardSkillsView() {
  // shortcut: D4 接上技能列表和详情。
  return <BoardPlaceholder />;
}
