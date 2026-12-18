/**
 * 消息里每种 `Part` 显示成什么，一种一行（`PART_VIEWS`）。`conversation.tsx` 对每一段调用 `renderPart`。
 * 加一种段落：在 `@minibot/protocol/api` 的 `Part` 里加上，写一个组件，在这里登记一行；漏了登记类型检查会报错。
 */
import type { ReactNode } from "react";
import { DeliverableCard } from "@/components/chat/deliverable-card.tsx";
import { Bubble, EventLine, ToolCall } from "@/components/chat/parts.tsx";
import { SecretCard, SecretFilledLine } from "@/components/chat/secret-card.tsx";
import { MarkdownBlock } from "@/components/markdown.tsx";
import { parseBlocks } from "@/lib/markdown.ts";
import { routineEventText } from "@/lib/routines.ts";
import type { Part } from "@minibot/protocol/api";

/** 画一段时要知道的：是不是当前成员自己说的话（靠右、墨色），以及要高亮的 `@名称`。 */
export type PartContext = { self: boolean; mentions: ReadonlySet<string> };

type PartView<K extends Part["kind"]> = (
  part: Extract<Part, { kind: K }>,
  key: string,
  ctx: PartContext,
) => ReactNode;

// 一段文字按 Markdown 分块，每块一个气泡：代码块和表格可以撑满整行。
const PART_VIEWS: { [K in Part["kind"]]: PartView<K> } = {
  text: (part, key, { self, mentions }) =>
    parseBlocks(part.text).map((block, b) => (
      <Bubble
        key={`${key}-${b}`}
        self={self}
        wide={block.kind === "code" || block.kind === "table"}
      >
        <MarkdownBlock block={block} mentions={mentions} onPrimary={self} />
      </Bubble>
    )),
  notice: (part, key) => (
    <Bubble key={key} muted>
      {part.text}
    </Bubble>
  ),
  // `routine` 工具成功保存了一条例行任务、`team_memory` 成功改了团队记忆时显示成事件行，别的工具调用显示成可以展开的一行。
  tool: (part) => {
    if (
      part.tool === "team_memory" &&
      part.state === "ok" &&
      (part.target === "append" || part.target === "replace")
    )
      return (
        <EventLine key={part.id} icon="memory">
          已更新团队记忆
        </EventLine>
      );
    const event = routineEventText(part);
    return event ? (
      <EventLine key={part.id}>{event}</EventLine>
    ) : (
      <ToolCall key={part.id} part={part} />
    );
  },
  deliverable: (part, key) => <DeliverableCard key={key} part={part} />,
  secret: (part, key) => <SecretCard key={key} part={part} />,
  "secret-filled": (part, key) => <SecretFilledLine key={key} part={part} />,
  // shortcut: D1 写上是哪个成员换的（「小王把它换到了 backup-01」「小王取消了它的机器」），前面带 `machine` 图标。
  "machine-changed": (part, key) => (
    <EventLine key={key}>{part.machine ? `换到了 ${part.machine}` : "取消了它的机器"}</EventLine>
  ),
};

/**
 * 把消息里的一段画出来。
 * @param index 这一段在消息里的下标，用来生成 React 的 `key`
 */
export function renderPart(part: Part, index: number, ctx: PartContext): ReactNode {
  // `part.kind` 和取出来的函数是对应的，但 TypeScript 推不出这种按键对应的关系。
  const view = PART_VIEWS[part.kind] as PartView<Part["kind"]>;
  return view(part, String(index), ctx);
}
