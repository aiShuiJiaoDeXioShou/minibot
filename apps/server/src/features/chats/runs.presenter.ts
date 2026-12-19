/**
 * 任务（runs 表的一行）在接口里怎么显示。对话的消息（`messages.presenter.ts`）和机器列表里的「上一次任务」都用这里的规则。
 */
import type { RunStatus } from "@minibot/protocol/api";

/**
 * 数据库里的任务状态在接口里怎么显示：还是 `running`、而它所在的机器不在线时是「失联」（`lost`），其余原样。
 * @param online 任务所在的机器现在是否在线
 */
export function shownStatus(status: Exclude<RunStatus, "lost">, online: boolean): RunStatus {
  return status === "running" && !online ? "lost" : status;
}
