/**
 * 时区名的校验：设置接口（默认时区）和例行任务（每条例行任务的时区）共用。纯函数，不碰数据库。
 */

/**
 * 校验一个 IANA 时区名（如 `Asia/Shanghai`、`UTC`），以这台机器上 Node 自带的时区数据为准。
 * `+08:00` 这种偏移量不算：它没有夏令时规则，不是时区名。
 * @returns 规范写法的时区名（大小写不对的会改过来，如 `asia/shanghai` → `Asia/Shanghai`）；不是合法的时区名时返回 `undefined`
 */
export function parseTimezone(name: string): string | undefined {
  if (!/^[A-Za-z][\w+-]*(\/[\w+-]+)*$/.test(name)) return undefined;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    // Intl 不认识这个名字时抛 RangeError
    return undefined;
  }
}
