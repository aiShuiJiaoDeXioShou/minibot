/**
 * 机器：装了 runner 的机器，和改名的请求体。
 */
import type { RunStatus } from "./messages.ts";

/**
 * 装了 runner 的一台机器。`online` 以 server 上有没有它的连接为准；`lastSeenAt` 在连上和断开时更新。
 * `ledger` 是 server 上的台账副本（Markdown），机器离线时也能看，`ledgerSyncedAt` 是它最近一次同步的时间。
 */
export type Machine = {
  id: string;
  name: string;
  online: boolean;
  /** server 自己那台机器，不能移除（PRD D-8）。 */
  isHost: boolean;
  os: string;
  arch: string;
  runnerVersion: string;
  lastSeenAt: number;
  ledger: string;
  ledgerSyncedAt?: number;
  /** 这台机器上正在执行的任务数。 */
  running: number;
  /** 这台机器上最近开始的一次任务，`at` 是它开始的时间；还没有过任务时没有这个字段。 */
  lastRun?: { status: RunStatus; at: number } | undefined;
};

/** `PATCH /api/machines/:id` 的请求体。 */
export type RenameMachineBody = { name: string };
