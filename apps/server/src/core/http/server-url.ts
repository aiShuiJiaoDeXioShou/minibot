/**
 * server 对外的地址：设了环境变量 `MINIBOT_URL` 时用它，没设时按网页的请求推断。加机器的命令、webhook 链接都用它拼。
 */

/**
 * server 对外的地址，不带结尾的 `/`。
 * 设了 `MINIBOT_URL`（`configured`）就用它；没设时按这次请求推断：有反向代理带来的 `X-Forwarded-Proto`、
 * `X-Forwarded-Host` 时用它们（经过多层代理时取第一个值），否则是 `http` 加请求的 `Host`。
 * 推断出来的是「发这次请求的浏览器访问 server 用的地址」：浏览器和 server 在同一台机器上时会是 `localhost`，
 * 别的机器用不了，这种情况要设 `MINIBOT_URL`。
 * @param configured `MINIBOT_URL` 的值（已去掉结尾的 `/`），没设时是 `undefined`
 * @param header 按名字取这次请求的请求头，如 `(name) => c.req.header(name)`
 */
export function resolveServerUrl(
  configured: string | undefined,
  header: (name: string) => string | undefined,
): string {
  if (configured) return configured;
  const first = (name: string) => header(name)?.split(",")[0]?.trim() || undefined;
  const proto = first("x-forwarded-proto") === "https" ? "https" : "http";
  const host = first("x-forwarded-host") ?? first("host") ?? "localhost";
  return `${proto}://${host}`;
}
