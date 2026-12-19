/**
 * 任务结束时的状态。runner 在 `done` 里报，网页的接口在它的基础上加上 `running` 和 `lost`（`RunStatus`）。
 */
import { z } from "zod";

/** 任务结束时的状态，只认这三种。 */
export const jobStatusSchema = z.enum(["succeeded", "failed", "cancelled"]);

/** 任务结束时的状态。 */
export type JobStatus = z.infer<typeof jobStatusSchema>;
