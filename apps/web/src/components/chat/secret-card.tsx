/**
 * 凭证卡片（D5）和填完之后的那一行。卡片写明是哪条连接要什么凭证、去哪里拿，一个密码输入框和「保存」；
 * 保存走 `PUT /api/connections/:id/secrets/:name`，值不进对话。填完后卡片变成「已填写」，对话里多一行「张三填写了 …」。
 */
import type { Part } from "@minibot/protocol/api";
import { Bubble, EventLine } from "@/components/chat/parts.tsx";

/**
 * 一张凭证卡片。
 * @param props.part 回复里的那一段
 */
export function SecretCard({ part }: { part: Extract<Part, { kind: "secret" }> }) {
  // shortcut: D5 换成真正的卡片（输入框、保存、已填写、不再需要），图标等新图标合进来后用 `key`。
  return (
    <Bubble muted>
      连接 {part.connection} 要一条凭证：{part.name}
    </Bubble>
  );
}

/**
 * 成员填了凭证之后的那一行。
 * @param props.part 那条消息里唯一的一段
 */
export function SecretFilledLine({ part }: { part: Extract<Part, { kind: "secret-filled" }> }) {
  // shortcut: D5 写上是哪个成员填的、连上与否和工具数。
  return <EventLine>已填写 {part.name}</EventLine>;
}
