/**
 * 成果和附件（D2、D7）的下载和预览地址，按 `@minibot/protocol/api` 的 `RawApi` 拼。不依赖 React。
 */
import type { RawApi } from "@minibot/protocol/api";

type FileQuery = RawApi["GET /api/files/:id"]["query"];

/**
 * 一个文件的地址。
 * @param inline 为真时是预览（浏览器里直接打开），否则是下载
 */
export function fileUrl(id: string, inline = false): string {
  const query: FileQuery = inline ? { inline: "1" } : {};
  const search = new URLSearchParams(query).toString();
  return `/api/files/${encodeURIComponent(id)}${search ? `?${search}` : ""}`;
}
