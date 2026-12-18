/**
 * 附件的上传（D7）：发消息前先上传，拿到文件 id 放进 `SendMessageBody.attachments`。格式见 `@minibot/protocol/api` 的 `RawApi`。
 * 用 `XMLHttpRequest` 而不是 `fetch`：要显示上传进度，`fetch` 拿不到上传方向的进度。不经 TanStack Query：
 * 上传的结果只属于这一个输入框，不进缓存。
 */
import { FILE_MAX_BYTES } from "@minibot/protocol";
import type { ApiError, FileRef, RawApi } from "@minibot/protocol/api";
import { ApiFailure } from "@/lib/api.ts";

/**
 * 上传一个文件的函数：`onProgress` 收到 0～100 的进度；`signal` 中止时放弃上传，Promise 以 `AbortError` 拒绝。
 * 输入框默认用 `uploadFile`，设计稿换成假的。
 */
export type Uploader = (
  file: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
) => Promise<FileRef>;

/**
 * 上传一个文件，请求体是原始内容，文件名放在 `X-File-Name`。超过 `FILE_MAX_BYTES` 的不发请求，直接失败。
 * @throws 状态码不是 2xx 时抛 `ApiFailure`，原因是 server 给的那句；网络断了也是 `ApiFailure`（状态码 0）
 */
export const uploadFile: Uploader = (file, onProgress, signal) =>
  new Promise<RawApi["POST /api/uploads"]["response"]>((resolve, reject) => {
    if (file.size > FILE_MAX_BYTES) return reject(new ApiFailure(413, "文件超过 20 MB 的上限"));
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/uploads");
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.setRequestHeader("x-file-name", encodeURIComponent(file.name));
    xhr.responseType = "json";
    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && e.total > 0) onProgress((e.loaded / e.total) * 100);
    });
    xhr.addEventListener("load", () => {
      const body = xhr.response as FileRef | ApiError | null;
      if (xhr.status >= 200 && xhr.status < 300 && body && "id" in body) resolve(body);
      else
        reject(
          new ApiFailure(
            xhr.status,
            (body && "error" in body && body.error) || `上传失败（${xhr.status}）`,
          ),
        );
    });
    xhr.addEventListener("error", () => reject(new ApiFailure(0, "连不上 server")));
    xhr.addEventListener("abort", () => reject(new DOMException("已取消", "AbortError")));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
