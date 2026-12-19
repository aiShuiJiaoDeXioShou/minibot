/**
 * Bot 装好、覆盖、改了归属或删了一条技能时，对话里那一行居中的事件行（D4，DESIGN.md「居中的事件行」），前面带 `skill` 图标。
 * 归属是某个 Bot 自己的时要写它的名称（「db-01 自己的」），名称由调用方按 id 查好传进来；查不到时写「它自己的」。
 */
import type { Part } from "@minibot/protocol/api";
import { EventLine } from "./parts.tsx";
import { skillEventText } from "#lib/skills/skills.ts";

/**
 * 技能改动的事件行。只用在 `skillEventText` 有文字的工具调用上。
 * @param props.part `skill` 工具调用，带着 server 填的 `skill` 字段
 * @param props.ownerName 归属是某个 Bot 自己的时，那个 Bot 的名称
 */
export function SkillEventLine({
  part,
  ownerName,
}: {
  part: Extract<Part, { kind: "tool" }>;
  ownerName?: string | undefined;
}) {
  return <EventLine icon="skill">{skillEventText(part, ownerName)}</EventLine>;
}
