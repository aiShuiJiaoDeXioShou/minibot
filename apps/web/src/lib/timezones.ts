/**
 * 设置页「默认时区」可选的时区怎么排、怎么按输入筛选（PRD R-3）。IANA 时区有 400 多个，常用的几个排在最前面，
 * 其余按名称排。不依赖 React，设置页、设计稿和测试共用。
 */

/**
 * 常用的时区：团队现在用的、这个浏览器所在的、`Asia/Shanghai`、`UTC`，去掉重复和空值，保持这个顺序。
 * @param browser 浏览器所在的时区；取不到时不传
 */
export function commonTimezones(current: string, browser?: string): string[] {
  const all = [current, browser, "Asia/Shanghai", "UTC"];
  return [...new Set(all.filter((tz): tz is string => Boolean(tz)))];
}

// 比较用的写法：不分大小写，空格、下划线、连字符都当成一样，例如「new york」能找到 America/New_York。
const loose = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .trim();

/**
 * 按输入筛选并排序：常用的在前（按 `common` 的顺序），其余在后（保持 `all` 的顺序）；同一个时区只出现一次。
 * 输入只有空白时全部保留。
 * @returns `common` 是筛选后还剩的常用时区，`rest` 是其余的
 */
export function filterTimezones(
  all: readonly string[],
  common: readonly string[],
  query: string,
): { common: string[]; rest: string[] } {
  const wanted = loose(query);
  const match = (tz: string) => !wanted || loose(tz).includes(wanted);
  const top = new Set(common);
  return {
    common: common.filter(match),
    rest: all.filter((tz) => !top.has(tz) && match(tz)),
  };
}
