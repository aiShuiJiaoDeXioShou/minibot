/**
 * 新密码的校验，改密码和用重置链接设新密码两处共用。规则和 server 一样（8～200 个字符，不去掉首尾空白），
 * 另外要求「再输一次」和第一次相同：这两处都看不到输入的明文，打错了就登不上。
 */

/** 新密码至少几个字符，和注册时一样。 */
export const PASSWORD_MIN = 8;

const PASSWORD_MAX = 200;

/**
 * 校验新密码和「再输一次」。
 * @returns 每个输入框下面要显示的问题；都没有问题时两个字段都不出现
 */
export function newPasswordProblems(
  password: string,
  again: string,
): { password?: string; again?: string } {
  if (password.length < PASSWORD_MIN) return { password: `新密码至少 ${PASSWORD_MIN} 个字符` };
  if (password.length > PASSWORD_MAX) return { password: `新密码不能超过 ${PASSWORD_MAX} 个字符` };
  if (again !== password) return { again: "两次输入的不一样" };
  return {};
}
