/**
 * 设新密码的两个表单的校验：设置页的「修改密码」，和用重置链接设新密码。现在的密码、新密码按各自接口的请求体 schema
 * （`changePasswordBodySchema`、`resetPasswordBodySchema`）检查，原因是 server 的原文；密码不去掉首尾空白，和 server 一样。
 * 另外要求「再输一次」和新密码相同：这两处都看不到输入的明文，打错了就登不上。
 */
import { changePasswordBodySchema, resetPasswordBodySchema } from "@minibot/protocol/api";
import { schemaProblem } from "#lib/form.ts";

/** 新密码和「再输一次」两个输入框下面要显示的问题；没有问题的输入框不出现。 */
type NewPasswordProblems = { password?: string; again?: string };

// 新密码不合格时只报新密码；合格了再看「再输一次」是否相同。
function withAgain(
  problem: string | undefined,
  draft: { password: string; again: string },
): NewPasswordProblems {
  if (problem) return { password: problem };
  return draft.again === draft.password ? {} : { again: "两次输入的不一样" };
}

/**
 * 「修改密码」表单每个输入框下面要显示的问题：现在的密码、新密码按 `changePasswordBodySchema` 检查，「再输一次」要和新密码相同。
 * 现在的密码对不对由 server 判断。
 * @returns 只有有问题的输入框有值；都没有问题时是空对象
 */
export function changePasswordProblems(draft: {
  current: string;
  password: string;
  again: string;
}): NewPasswordProblems & { current?: string } {
  const current = schemaProblem(changePasswordBodySchema.shape.current, draft.current);
  const fresh = withAgain(
    schemaProblem(changePasswordBodySchema.shape.password, draft.password),
    draft,
  );
  return current ? { current, ...fresh } : fresh;
}

/**
 * 用重置链接设新密码的表单每个输入框下面要显示的问题：新密码按 `resetPasswordBodySchema` 检查，「再输一次」要和新密码相同。
 * @returns 只有有问题的输入框有值；都没有问题时是空对象
 */
export function resetPasswordProblems(draft: {
  password: string;
  again: string;
}): NewPasswordProblems {
  return withAgain(schemaProblem(resetPasswordBodySchema.shape.password, draft.password), draft);
}
