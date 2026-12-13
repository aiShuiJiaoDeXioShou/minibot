/** 生成随机 id。 */

/**
 * 生成一个 UUID（v4）。不直接用 `crypto.randomUUID()`：server 只提供 HTTP（PRD 第 5 节），
 * 不在 localhost 打开时浏览器不给这个函数，`crypto.getRandomValues` 则一直可用。
 */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  // 按 RFC 4122 标上版本 4 和变体。
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
