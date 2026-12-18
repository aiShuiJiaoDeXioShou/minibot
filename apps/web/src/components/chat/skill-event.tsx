/**
 * Bot 装好、覆盖、改了归属或删了一条技能时，对话里那一行居中的事件行（D4，DESIGN.md「居中的事件行」），前面带 `skill` 图标。
 * 归属是某个 Bot 自己的时要写它的名称（「db-01 自己的」），名称从 Bot 列表的缓存里取；取不到时写「它自己的」。
 */
import type { Part } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { EventLine } from "@/components/chat/parts.tsx";
import { botsQuery } from "@/lib/queries/bots.ts";
import { skillEventText } from "@/lib/skills.ts";

/**
 * 技能改动的事件行。只用在 `skillEventText` 有文字的工具调用上。
 * @param props.part `skill` 工具调用，带着 server 填的 `skill` 字段
 */
export function SkillEventLine({ part }: { part: Extract<Part, { kind: "tool" }> }) {
  const owner = part.skill?.owner;
  const bots = useQuery({ ...botsQuery, enabled: owner?.kind === "bot" });
  const name =
    owner?.kind === "bot" ? bots.data?.find((b) => b.id === owner.botId)?.name : undefined;
  return <EventLine icon="skill">{skillEventText(part, name)}</EventLine>;
}
