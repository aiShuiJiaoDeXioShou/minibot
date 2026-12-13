/** 时间、耗时、字节数的显示格式（DESIGN.md「Voice & Content Strategy」一节）。只用本地时区。 */

const pad = (n: number) => String(n).padStart(2, "0");
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * 显示一个时刻：今天是「10:02」，昨天是「昨天 22:14」，今年更早是「12-19 18:00」，往年带年份。
 * @param now 判断「今天」「昨天」用的当前时刻，默认 `Date.now()`
 */
export function formatTime(at: number, now = Date.now()) {
  const d = new Date(at);
  const n = new Date(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay(d, n)) return hm;
  const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
  if (sameDay(d, yesterday)) return `昨天 ${hm}`;
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
  return d.getFullYear() === n.getFullYear() ? md : `${d.getFullYear()}-${md}`;
}

/** 显示一段耗时：「48 秒」「1 分 04 秒」「2 小时 05 分」。不足 1 秒算 1 秒。 */
export function formatDuration(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${Math.floor(s / 60)} 分 ${pad(s % 60)} 秒`;
  return `${Math.floor(s / 3600)} 小时 ${pad(Math.floor((s % 3600) / 60))} 分`;
}

/** 显示字节数：「512 B」「3.2 KB」。只用到 KB，团队记忆和输出截断的上限都在这个量级。 */
export function formatBytes(n: number) {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}
