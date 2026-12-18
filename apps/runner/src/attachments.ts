/**
 * D7 附件：任务开始前把 `job.attachments` 经 `ATTACHMENT_PATH` 下载到机器上的 `attachments/<messageId>/<name>`（`home.ts` 的 `attachmentDir`），
 * 在交给模型的那条消息后面写明每个附件的路径；所选的模型支持图片输入（`job.model.input` 里有 `image`）时，图片附件同时作为图片交给模型。
 */
import type { Feature, FeatureContext, Prepared } from "./features.ts";

/**
 * 下载这次任务的附件并说明它们在哪里。没有附件时什么都不做。
 * @returns 追加在用户消息后面的文字和要交给模型的图片
 */
async function downloadAttachments(ctx: FeatureContext): Promise<Prepared | void> {
  if (ctx.job.attachments.length === 0) return;
  // shortcut: D7 在这里下载附件、写明路径、按模型是否支持图片决定要不要带上图片。
}

/** 附件这条功能。 */
export const attachmentsFeature: Feature = { prepare: downloadAttachments };
