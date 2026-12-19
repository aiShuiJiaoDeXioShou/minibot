/**
 * 表单校验：用 `@minibot/protocol/api` 里的请求体 schema 检查表单里填的值，和 server 校验请求体是同一份规则，网页不另写一份。
 * 原因的取法和 server 的 `parseBody` 一样，取第一条不合格的原因，所以表单上显示的就是 server 对同一个值会返回的原文。
 * schema 管不了、要看网页缓存才知道的检查（比如和已有的 Bot 重名）不在这里，由各个表单接在后面。
 *
 * 参数的类型只写了这里用到的 `safeParse` 和它给出的原因，protocol 里的 zod schema 都符合；网页因此不用为了一个类型依赖 zod。
 */

// zod schema 的 `safeParse` 里这里用到的部分：通过了没有，没通过时的原因。
type Schema = {
  safeParse(
    value: unknown,
  ): { success: true } | { success: false; error: { issues: readonly { message: string }[] } };
};

/**
 * 按 schema 检查表单里的值：整个请求体（如 `sendMessageBodySchema`），或者请求体里的一个字段（如 `createBotBodySchema.shape.name`）。
 * schema 会去掉首尾空白的字段，调用方不用先去掉。
 * @returns 合格时是 `undefined`；不合格时是第一条原因，和 server 收到同一个值时报的一样
 */
export function schemaProblem(schema: Schema, value: unknown): string | undefined {
  const result = schema.safeParse(value);
  if (result.success) return undefined;
  // 校验失败时 zod 至少给一条原因，后面的默认原因只是让类型完整。
  return result.error.issues[0]?.message ?? "填写的内容不对";
}
