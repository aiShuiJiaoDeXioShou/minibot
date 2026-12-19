/**
 * 成员上传附件时给的文件名怎么清洗（D7）。不碰数据库的纯函数，上传的接口（`uploads.routes.ts`）解出请求头里的文件名后调用。
 * 文件名只用于显示和下载，不拼进磁盘路径（见 `files.service.ts`），清洗是为了显示出来不骗人、放进响应头不出错。
 */

/** 文件名最多几个字符（和 `RawApi` 里 `X-File-Name` 的约定一致）。 */
export const FILE_NAME_MAX = 255;

// 控制字符、换行，以及会把显示顺序倒过来的 Unicode 方向控制字符（让 `gpj.exe` 显示成 `exe.jpg` 之类）。
// oxlint-disable-next-line no-control-regex -- 这里就是要匹配并去掉控制字符
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/**
 * 清洗成员给的文件名：路径分隔符换成 `_`，去掉控制字符和方向控制字符，去掉首尾空白，`.`、`..` 换成 `_`，
 * 超过 `FILE_NAME_MAX` 个字符时截掉主名的末尾、保留扩展名（16 个字符以内的才算扩展名）。
 * @returns 清洗后什么都不剩时返回 `undefined`
 */
export function cleanFileName(raw: string): string | undefined {
  let name = raw.replace(UNSAFE_CHARS, "").replace(/[/\\]/g, "_").trim();
  if (name === "") return undefined;
  if (/^\.+$/.test(name)) name = "_";
  const chars = [...name];
  if (chars.length <= FILE_NAME_MAX) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : [];
  return [...chars.slice(0, FILE_NAME_MAX - ext.length), ...ext].join("");
}
