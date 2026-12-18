/** 附件的上传（D7）：发消息前先上传，拿到文件 id 放进 `SendMessageBody.attachments`。格式见 `@minibot/protocol/api` 的 `RawApi`。 */
import type { FileRef, RawApi } from "@minibot/protocol/api";
import { ApiFailure } from "@/lib/api.ts";

/**
 * 上传一个文件，请求体是原始内容，文件名放在 `X-File-Name`。
 * shortcut: D7 换成能显示进度的 `XMLHttpRequest`，在上传前按 `FILE_MAX_BYTES` 先挡一次。
 * @throws 状态码不是 2xx 时抛 `ApiFailure`，原因是 server 给的那句
 */
export async function uploadFile(file: File): Promise<RawApi["POST /api/uploads"]["response"]> {
  const res = await fetch("/api/uploads", {
    method: "POST",
    headers: {
      "content-type": file.type || "application/octet-stream",
      "x-file-name": encodeURIComponent(file.name),
    },
    body: file,
  });
  const body = (await res.json().catch(() => undefined)) as
    | FileRef
    | { error?: string }
    | undefined;
  if (!res.ok)
    throw new ApiFailure(
      res.status,
      (body && "error" in body && body.error) || `上传失败（${res.status}）`,
    );
  return body as FileRef;
}
