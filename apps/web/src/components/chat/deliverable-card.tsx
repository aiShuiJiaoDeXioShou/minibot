/**
 * 对话里的成果卡片（D2）：回复里的 `deliverable` 段画成通用的文件卡片（`components/files/file-card.tsx`），被删后显示「文件已删除」。
 * 它和交付它的那次 `deliver` 工具调用靠 `toolCallId` 对上：调用成功后卡片画在那次调用的位置、不再显示那一行（`placeDeliverables`）。
 */
import type { Part } from "@minibot/protocol/api";
import { FileCard } from "#components/files/file-card.tsx";

type DeliverablePart = Extract<Part, { kind: "deliverable" }>;

/**
 * 一张成果卡片。
 * @param props.part 回复里的那一段
 */
export function DeliverableCard({ part }: { part: DeliverablePart }) {
  return <FileCard file={part.file} note={part.note} removed={part.removed} />;
}

/**
 * 一条回复里，成功的 `deliver` 调用换成它交付的成果卡片（PRD F-3：卡片在这次调用的位置）。
 * @returns `byCall`：工具调用的 id → 要画在那里的卡片；`placed`：已经画在调用位置的卡片，它们自己那一段不再画。
 *   调用还在执行或失败的，卡片画在它自己的位置，调用照常显示
 */
export function placeDeliverables(parts: readonly Part[]): {
  byCall: ReadonlyMap<string, DeliverablePart[]>;
  placed: ReadonlySet<string>;
} {
  const ok = new Set(
    parts.flatMap((p) =>
      p.kind === "tool" && p.tool === "deliver" && p.state === "ok" ? [p.id] : [],
    ),
  );
  const byCall = new Map<string, DeliverablePart[]>();
  const placed = new Set<string>();
  for (const p of parts) {
    if (p.kind !== "deliverable" || !ok.has(p.toolCallId)) continue;
    byCall.set(p.toolCallId, [...(byCall.get(p.toolCallId) ?? []), p]);
    placed.add(p.deliverableId);
  }
  return { byCall, placed };
}
