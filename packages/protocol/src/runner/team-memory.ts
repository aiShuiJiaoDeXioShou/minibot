/**
 * `team_memory` 工具的参数（D6）。
 *
 * 参数里没列出的字段原样留在解析结果里（`looseObject`）。
 */
import { z } from "zod";
import { filled, looseObject } from "#common/fields.ts";

/**
 * `team_memory` 工具的参数（D6）。`append` 在末尾另起一段追加；`replace` 把 `old` 换成 `new`，`old` 必须在全文里恰好出现一次
 * （和 `edit` 工具的规则一样），`new` 可以是空字符串（删掉那一段）。
 */
export const teamMemoryArgsSchema = z.discriminatedUnion("action", [
  looseObject({ action: z.literal("read") }),
  looseObject({ action: z.literal("append"), text: filled }),
  looseObject({ action: z.literal("replace"), old: filled, new: z.string() }),
]);

/** `team_memory` 工具的参数，各个动作见 `teamMemoryArgsSchema`。 */
export type TeamMemoryArgs = z.infer<typeof teamMemoryArgsSchema>;
