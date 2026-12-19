/**
 * 各个 schema 共用的写法：对象、有内容的字符串、非负整数。只在本包里用，包入口不导出。
 *
 * 对象和有内容的字符串没有直接用 zod 自带的写法，原因写在各自的注释里。
 */
import { z } from "zod";

/**
 * 对象：列出的字段按 schema 校验，没列出的字段不校验、原样留在解析结果里（运行时就是 `z.looseObject`）。
 * 推出的类型和 `z.object` 的一样，只有列出的字段，不带 `[k: string]: unknown`：没列出的字段不是约定的一部分，
 * 带上索引签名后，拼消息时写错的字段名不再报错，`Omit<Job, …>` 也会把列出的字段全部丢掉。
 * 需要类型上也带着其余字段时，在后面接 `.catchall(z.unknown())`。
 */
export function looseObject<T extends z.core.$ZodLooseShape>(shape: T) {
  // 只改推出的类型：运行时的 catchall 仍是 `z.looseObject` 设的 `z.unknown()`。
  return z.looseObject(shape) as unknown as ReturnType<typeof z.object<T>>;
}

/**
 * 有内容的字符串：去掉首尾空白后不是空的。名称、指令、id 这类不能为空的字段用它。
 * 只检查不改值，所以不用 zod 的 `.trim()`：它会把通过校验的值也去掉首尾空白。
 */
export const filled = z.string().refine((text) => text.trim() !== "", "不能为空");

/**
 * 非负的整数：序号、大小、上下文窗口这类计数。`z.int()` 只认安全整数（`Number.isSafeInteger`），
 * 大于 `Number.MAX_SAFE_INTEGER` 的、带小数的、`1e400` 这样解析成 `Infinity` 的都不通过。
 */
export const count = z.int().min(0);
