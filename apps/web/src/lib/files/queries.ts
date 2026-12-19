/**
 * 成果的取法和删除（D2）、文件占用、按文字预览时文件的内容（D2、D7），以及附件的上传（D7）。下载和预览的地址在 `files.ts`。
 * 成果有变化时 server 发 `changed: deliverables`，`lib/live/events.ts` 作废 `fileQueries.allDeliverables()` 下面的全部缓存
 * （全团队的、每个 Bot 的、文件占用）。
 */
import { FILE_MAX_BYTES } from "@minibot/protocol";
import type { ApiError, FileRef, RawApi } from "@minibot/protocol/api";
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api, ApiFailure } from "#lib/api.ts";
import { fileUrl } from "./files.ts";

/** 看板一次取几份成果（PRD F-5）。 */
const BOARD_PAGE = 50;

/**
 * 读一个可以按文字预览的文件（`FileRef.preview` 是 `text` 或 `markdown`）。server 只给 1 MB 以内的文件这种预览。
 * 和 `lib/api.ts` 的 `api()` 一样，失败时抛带中文原因的错误。
 */
async function fetchFileText(id: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(fileUrl(id, true));
  } catch (error) {
    throw new Error("连不上 server，检查网络后重试", { cause: error });
  }
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => undefined);
    const reason =
      typeof body === "object" && body !== null && "error" in body
        ? String((body as { error: unknown }).error)
        : `读取失败（${res.status}）`;
    throw new Error(reason);
  }
  return res.text();
}

/**
 * 文件这一类数据的查询。`allDeliverables` 只有键：全团队的成果就存在这个键下，每个 Bot 的成果、文件占用的键以它开头。
 * 其余的直接交给 `useQuery`（`teamDeliverables` 交给 `useInfiniteQuery`）。
 */
export const fileQueries = {
  allDeliverables: () => ["deliverables"] as const,
  /** 全团队的成果，最新的在前，一页 `BOARD_PAGE` 份；一页不满就是取完了。 */
  teamDeliverables: () =>
    infiniteQueryOptions({
      queryKey: fileQueries.allDeliverables(),
      queryFn: ({ pageParam }) =>
        api("GET /api/deliverables", {
          query: { limit: BOARD_PAGE, ...(pageParam !== undefined && { before: pageParam }) },
        }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => (last.length < BOARD_PAGE ? undefined : last.at(-1)?.id),
    }),
  /** 一个 Bot 的成果，最新的在前，全部。 */
  botDeliverables: (botId: string) =>
    queryOptions({
      queryKey: [...fileQueries.allDeliverables(), "bot", botId] as const,
      queryFn: () => api("GET /api/bots/:id/deliverables", { params: { id: botId } }),
    }),
  /** server 上的文件一共占多大。放在成果下面，`changed: deliverables` 时一起重新取。 */
  usage: () =>
    queryOptions({
      queryKey: [...fileQueries.allDeliverables(), "usage"] as const,
      queryFn: () => api("GET /api/files/usage"),
    }),
  /** 按文字预览的文件内容。内容不会变，取过一次就不再重取。 */
  text: (fileId: string) =>
    queryOptions({
      queryKey: ["files", fileId, "text"] as const,
      queryFn: () => fetchFileText(fileId),
      staleTime: Infinity,
    }),
};

/** 删除一份成果。成功后重新取成果的列表（对话里的卡片由 `part` 事件改成已删除）。 */
export function useDeleteDeliverable() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api("DELETE /api/deliverables/:id", { params: { id } }),
    onSuccess: () => void client.invalidateQueries({ queryKey: fileQueries.allDeliverables() }),
  });
}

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
 * 上传一个附件（D7）：发消息前先上传，拿到文件 id 放进 `SendMessageBody.attachments`。格式见 `@minibot/protocol/api` 的 `RawApi`。
 * 请求体是原始内容，文件名放在 `X-File-Name`。超过 `FILE_MAX_BYTES` 的不发请求，直接失败。
 * 用 `XMLHttpRequest` 而不是 `fetch`：要显示上传进度，`fetch` 拿不到上传方向的进度。不经 TanStack Query：
 * 上传的结果只属于这一个输入框，不进缓存。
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
