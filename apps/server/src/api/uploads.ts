/**
 * 附件的上传（D7）：成员发消息前先 `POST /uploads` 拿到文件 id（格式见 `@minibot/protocol/api` 的 `RawApi`）；
 * runner 下载附件的入口 `GET /runner/attachments/:id`（任务令牌鉴权，`@minibot/protocol` 的 `ATTACHMENT_PATH`）。
 * 发消息时怎么带附件在 `messages.ts` 和 `../runs.ts`，清洗文件名、判断类型、谁能下载在 `../attachments.ts`。
 *
 * - 上传先看 `Content-Length`：声明的就超过 20 MB 时不读请求体直接 413；没有声明或者声明得不对的，边存边数，超了同样 413。
 * - runner 下载时只认这次任务清单里的（开始任务时的 `job.attachments` 和插话带来的），别的一律 404，不区分「有这个文件但不给你」。
 */
import { Readable } from "node:stream";
import { FILE_MAX_BYTES } from "@minibot/protocol";
import type { FileRef } from "@minibot/protocol/api";
import { Hono } from "hono";
import { cleanFileName, FILE_NAME_MAX, mayDownload, saveUpload } from "../attachments.ts";
import { FileTooLargeError } from "../files.ts";
import type { ApiDeps } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { runnerJob } from "#core/http/runner-job.ts";

const TOO_LARGE = `文件超过 ${FILE_MAX_BYTES / 1024 / 1024} MB 的上限`;

/**
 * 从 `X-File-Name` 取出文件名：`encodeURIComponent` 编码过的，解码后清洗。
 * @throws 没有、解不开、清洗后为空、超过 `FILE_NAME_MAX` 个字符时抛 400
 */
function fileName(raw: string | undefined): string {
  if (!raw) throw new HttpError(400, "请在 X-File-Name 里写文件名");
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // 不是合法的百分号编码：按约定是请求不对。
    throw new HttpError(400, "X-File-Name 要用 encodeURIComponent 编码");
  }
  if ([...decoded].length > FILE_NAME_MAX)
    throw new HttpError(400, `文件名不能超过 ${FILE_NAME_MAX} 个字符`);
  const name = cleanFileName(decoded);
  if (!name) throw new HttpError(400, "文件名不能为空");
  return name;
}

/** 附件上传和 runner 下载附件的接口，挂在 `/api` 下。 */
export function uploadsApi({ files, hub }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.post("/uploads", async (c) => {
    const member = currentMember(c);
    const name = fileName(c.req.header("x-file-name"));
    const declared = Number(c.req.header("content-length"));
    if (Number.isFinite(declared) && declared > FILE_MAX_BYTES) throw new HttpError(413, TOO_LARGE);
    const body = c.req.raw.body ?? new Blob([]).stream();
    try {
      const file = await saveUpload(files, { name, body, memberId: member.id });
      return c.json(file satisfies FileRef);
    } catch (error) {
      if (error instanceof FileTooLargeError) throw new HttpError(413, TOO_LARGE);
      throw error;
    }
  });

  api.get("/runner/attachments/:id", async (c) => {
    const job = runnerJob(c, hub);
    const id = c.req.param("id");
    const found = mayDownload(hub, job.id, id) ? await files.open(id) : undefined;
    if (!found) throw new HttpError(404, "没有这个附件，或者它不在这次任务的附件里");
    c.header("Content-Type", found.row.mime);
    c.header("Content-Length", String(found.row.size));
    return c.body(Readable.toWeb(found.stream()) as ReadableStream<Uint8Array>);
  });

  return api;
}
