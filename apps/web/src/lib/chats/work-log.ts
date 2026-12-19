/**
 * 把一条回复里连续的工具调用归成一段工作记录（DESIGN.md「工作记录」），并算出这一段收起时的那句摘要。
 * 不含界面，由 `components/chat/work-log.tsx` 显示。显示成事件行或成果卡片的工具调用不算作工作记录的一步，判断也放在这里，
 * 规则和 `components/chat/part-kinds.tsx` 里 `tool` 那一行一致。
 */
import type { Part } from "@minibot/protocol/api";
import { connectionEventText, hidesToolLine, toolArgs } from "#lib/connections/connections.ts";
import { routineEventText } from "#lib/routines/routines.ts";
import { skillEventText } from "#lib/skills/skills.ts";

/** 一次工具调用。 */
export type ToolPart = Extract<Part, { kind: "tool" }>;

/**
 * 这一段是不是工作记录里的一步。显示成事件行（例行任务、技能、连接、团队记忆的改动）、
 * 换成成果卡片（成功的 `deliver`）或者不显示（`request_secret`）的工具调用不是。
 * @param parts 这条消息的全部段落，用来判断 `deliver` 有没有对应的成果
 */
function isWorkStep(part: Part, parts: readonly Part[]): part is ToolPart {
  if (part.kind !== "tool" || hidesToolLine(part)) return false;
  if (
    part.tool === "deliver" &&
    part.state === "ok" &&
    parts.some((p) => p.kind === "deliverable" && p.toolCallId === part.id)
  )
    return false;
  if (
    part.tool === "team_memory" &&
    part.state === "ok" &&
    (part.target === "append" || part.target === "replace")
  )
    return false;
  return !connectionEventText(part) && !routineEventText(part) && !skillEventText(part);
}

/** 排好的一段：普通的段落（`index` 是它在传入数组里的下标），或者连续几步合成的一段工作记录。 */
export type Segment =
  | { kind: "part"; part: Part; index: number }
  | { kind: "work"; key: string; steps: ToolPart[] };

/**
 * 把连续的工作步骤合成一段工作记录，其余段落原样保留，顺序不变。
 * @param parts 要显示的段落
 * @param all 这条消息的全部段落，默认就是 `parts`；调用方滤掉了一些段落时传原来的
 */
export function segmentParts(parts: readonly Part[], all: readonly Part[] = parts): Segment[] {
  const out: Segment[] = [];
  parts.forEach((part, index) => {
    if (!isWorkStep(part, all)) {
      out.push({ kind: "part", part, index });
      return;
    }
    const last = out.at(-1);
    if (last?.kind === "work") last.steps.push(part);
    else out.push({ kind: "work", key: `work-${part.id}`, steps: [part] });
  });
  return out;
}

/**
 * 工作记录收起时的摘要。
 * @returns `text`：按类型统计的一句话，如「已运行 3 条命令，已修改 1 个文件」；`failed`：失败的步数；
 *   `running`：还有没出结果的步骤
 */
export function workSummary(steps: readonly ToolPart[]): {
  text: string;
  failed: number;
  running: boolean;
} {
  let commands = 0;
  let others = 0;
  const read = new Set<string>();
  const changed = new Set<string>();
  for (const s of steps) {
    if (s.tool === "bash") commands++;
    else if (s.tool === "read") read.add(s.target);
    else if (s.tool === "write" || s.tool === "edit") changed.add(s.target);
    else others++;
  }
  const text = [
    commands && `已运行 ${commands} 条命令`,
    read.size && `已读取 ${read.size} 个文件`,
    changed.size && `已修改 ${changed.size} 个文件`,
    others && `已调用 ${others} 次工具`,
  ]
    .filter(Boolean)
    .join("，");
  return {
    text,
    failed: steps.filter((s) => s.state === "error").length,
    running: steps.some((s) => s.state === "running"),
  };
}

/**
 * 一步在列表里的那行字和展开后的完整内容。
 * @returns `label`：一行里显示的，超长由界面省略；`full`：展开后放在输出上面的完整命令或参数，连接工具没有参数时是空字符串
 */
export function stepText(part: ToolPart): { label: string; full: string } {
  if (part.mcp) {
    const args = toolArgs(part.target);
    return {
      label: `${part.mcp.connection} · ${part.mcp.tool} ${args.short}`.trim(),
      full: args.full,
    };
  }
  const label = part.tool === "bash" ? part.target : `${part.tool} ${part.target}`.trim();
  return { label, full: label };
}
