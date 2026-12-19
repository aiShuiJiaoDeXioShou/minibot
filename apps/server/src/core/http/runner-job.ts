/**
 * 任务令牌的 HTTP 接口（`/api/runner/…`，runner 调用）的鉴权：按请求头里的任务令牌认出是哪个执行中的任务。
 * 这些路径不要求登录，处理函数第一步调用 `runnerJob`。
 */
import { AppError } from "#core/errors.ts";
import type { Hub, RunningJob } from "#core/hub/hub.ts";
import type { ApiContext } from "./env.ts";

/**
 * 认出这次请求是哪个任务发的：请求头 `Authorization: Bearer <任务令牌>`，和 `/api/stream` 同一套。
 * @returns 执行中的那个任务：哪台机器上、哪个 Bot 的
 * @throws 没带令牌、令牌无效或任务已结束时抛 `AppError("unauthenticated", …)`（401），原因是给模型看的
 */
export function runnerJob(c: ApiContext, hub: Hub): RunningJob {
  const token = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
  const job = token ? hub.jobByToken(token) : undefined;
  if (!job) throw new AppError("unauthenticated", "任务令牌无效或任务已结束");
  return job;
}
