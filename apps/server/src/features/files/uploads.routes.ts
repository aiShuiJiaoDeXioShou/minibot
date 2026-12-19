/**
 * 附件的上传（D7）：成员发消息前先 `POST /uploads` 拿到文件 id（格式见 `@minibot/protocol/api` 的 `RawApi`）；
 * runner 下载附件的入口 `GET /runner/attachments/:id`（任务令牌鉴权，`@minibot/protocol` 的 `ATTACHMENT_PATH`）。挂在 `/api` 下。
 * 发消息时怎么带附件在 `features/chats/`，清洗文件名在 `file-name.ts`，存文件、谁能下载在 `attachments.service.ts`。
 *
 * - 文件名在请求头 `X-File-Name` 里，`encodeURIComponent` 编码过：先解码，再数长度，再清洗。
 * - 上传先看 `Content-Length`：声明的就超过 20 MB 时不读请求体直接 413；没有声明或者声明得不对的，边存边数，超了同样 413。
 * - runner 下载时只认这次任务清单里的（开始任务时的 `job.attachments` 和插话带来的），别的一律 404，不区分「有这个文件但不给你」。
 */
import { Readable } from "node:stream";
import type { FileRef } from "@minibot/protocol/api";
import { Hono } from "hono";
import { AppError } from "#core/errors.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { runnerJob } from "#core/http/runner-job.ts";
import type { Hub } from "#core/hub/hub.ts";
import type { AttachmentsService } from "./attachments.service.ts";
import { cleanFileName, FILE_NAME_MAX } from "./file-name.ts";

/**
 * 从 `X-File-Name` 取出文件名：`encodeURIComponent` 编码过的，解码后清洗。
 * @throws 没有、解不开、超过 `FILE_NAME_MAX` 个字符、清洗后为空时抛 `AppError("invalid", …)`
 */
function fileName(raw: string | undefined): string {
  if (!raw) throw new AppError("invalid", "请在 X-File-Name 里写文件名");
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // 不是合法的百分号编码：按约定是请求不对。
    throw new AppError("invalid", "X-File-Name 要用 encodeURIComponent 编码");
  }
  if ([...decoded].length > FILE_NAME_MAX)
    throw new AppError("invalid", `文件名不能超过 ${FILE_NAME_MAX} 个字符`);
  const name = cleanFileName(decoded);
  if (!name) throw new AppError("invalid", "文件名不能为空");
  return name;
}

/**
 * 附件上传和 runner 下载附件的接口。
 * @param hub 认 runner 的任务令牌（`runnerJob`）
 */
export function createUploadsRoutes(attachments: AttachmentsService, hub: Hub) {
  return new Hono<ApiEnv>()
    .post("/uploads", async (c) => {
      const memberId = currentMember(c).id;
      const name = fileName(c.req.header("x-file-name"));
      const file = await attachments.upload({
        name,
        size: Number(c.req.header("content-length")),
        body: c.req.raw.body ?? new Blob([]).stream(),
        memberId,
      });
      return c.json(file satisfies FileRef);
    })
    .get("/runner/attachments/:id", async (c) => {
      const job = runnerJob(c, hub);
      const { file, stream } = await attachments.download(job.id, c.req.param("id"));
      c.header("Content-Type", file.mime);
      c.header("Content-Length", String(file.size));
      return c.body(Readable.toWeb(stream()) as ReadableStream<Uint8Array>);
    });
}
