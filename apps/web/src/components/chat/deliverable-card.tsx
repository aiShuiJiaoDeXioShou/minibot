/**
 * 对话里的成果卡片（D2）：文件名、大小、说明、下载；文本、Markdown、图片可以直接预览；成果被删后显示「已删除」。
 * 下载和预览的地址按 `@minibot/protocol/api` 的 `RawApi` 拼。D7 的附件用同一种卡片（`attachments.tsx`）。
 */
import type { Part } from "@minibot/protocol/api";
import { Bubble } from "@/components/chat/parts.tsx";

/**
 * 一张成果卡片。
 * @param props.part 回复里的那一段
 */
export function DeliverableCard({ part }: { part: Extract<Part, { kind: "deliverable" }> }) {
  // shortcut: D2 换成真正的卡片（大小、说明、下载、预览、已删除），图标等新图标合进来后用 `file` 和 `download`。
  return <Bubble muted>{part.file.name}</Bubble>;
}
