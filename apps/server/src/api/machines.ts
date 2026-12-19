/**
 * 机器的接口（PRD N-1）：`GET /machines` 列表、`PATCH /machines/:id` 改名、`DELETE /machines/:id` 移除。
 * 机器不由接口创建：runner 第一次连上时由 `persist.ts` 写进 `machines` 表。
 *
 * - `online` 和 `running` 来自 hub（内存里的连接和任务），不来自数据库；`lastRun` 来自 `runs` 表（按任务记下的 `machine_id`，
 *   Bot 换过机器也不会算错），机器离线时还没结束的显示成失联。
 * - 移除一台还连着的机器：先让 hub 用 `REJECT_CODE` 断开它（runner 收到后退出、不重连，原因写在它的日志里），
 *   它上面执行中的任务随之标成失败；等这些任务的回复存完，再删数据库里的行，它的机器凭证随行作废，那个 runner 再连会被拒绝。
 *   要让那台机器重新加入，在它上面删掉机器凭证（runner 数据目录里的 `machine.json`）再用加入密钥启动，它作为一台新机器加入，上面没有 Bot。
 * - 移除机器不删 Bot（D1）：外键把它们的 `machine_id` 置空，它们变成「没有机器」，对话、记忆、例行任务等都留着。
 * - 主机不能移除（PRD D-8）：server 会一直把主机 runner 拉起来，移除了也会马上回来。
 */
import { REJECT_REASON } from "@minibot/protocol";
import type { Machine, Ok, RenameMachineBody } from "@minibot/protocol/api";
import { asc, desc, eq, isNotNull } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "#core/db/client.ts";
import type { Hub } from "#core/hub/hub.ts";
import { shownStatus } from "#features/chats/runs.presenter.ts";
import { bots, machines, runs } from "#core/db/schema/index.ts";
import { type ApiDeps, text } from "./http.ts";
import type { ApiEnv } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";

const NAME_MAX = 40;

async function listMachines(db: Db, hub: Hub): Promise<Machine[]> {
  const rows = await db
    .select()
    .from(machines)
    .orderBy(desc(machines.isHost), asc(machines.createdAt), asc(machines.id));
  // 每台机器上最近开始的一次任务。
  const last = await db
    .selectDistinctOn([runs.machineId], {
      machineId: runs.machineId,
      status: runs.status,
      startedAt: runs.startedAt,
    })
    .from(runs)
    .where(isNotNull(runs.machineId))
    .orderBy(runs.machineId, desc(runs.startedAt));
  const lastByMachine = new Map(last.map((run) => [run.machineId, run]));
  const running = new Map<string, number>();
  for (const job of hub.running())
    running.set(job.machineId, (running.get(job.machineId) ?? 0) + 1);

  return rows.map((row) => {
    const online = hub.isOnline(row.id);
    const lastRun = lastByMachine.get(row.id);
    return {
      id: row.id,
      name: row.name,
      online,
      isHost: row.isHost,
      os: row.os,
      arch: row.arch,
      runnerVersion: row.runnerVersion,
      lastSeenAt: row.lastSeenAt.getTime(),
      ledger: row.ledger,
      ...(row.ledgerSyncedAt && { ledgerSyncedAt: row.ledgerSyncedAt.getTime() }),
      running: running.get(row.id) ?? 0,
      ...(lastRun && {
        lastRun: { status: shownStatus(lastRun.status, online), at: lastRun.startedAt.getTime() },
      }),
    };
  });
}

/** 机器的三个接口，挂在 `/api` 下。 */
export function machinesApi({ db, hub, events, persist, runs: jobs }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/machines", async (c) => c.json((await listMachines(db, hub)) satisfies Machine[]));

  api.patch("/machines/:id", async (c) => {
    const id = c.req.param("id");
    const body: RenameMachineBody = {
      name: text(await jsonBody(c), "name", "名称", { max: NAME_MAX }),
    };
    const updated = await db
      .update(machines)
      .set({ name: body.name })
      .where(eq(machines.id, id))
      .returning({ id: machines.id });
    if (updated.length === 0) throw new HttpError(404, "没有这台机器");
    events.publish({ type: "changed", resource: "machines" });
    const machine = (await listMachines(db, hub)).find((m) => m.id === id);
    // 改完名到重新读出来之间，这台机器被别人移除了。
    if (!machine) throw new HttpError(404, "没有这台机器");
    return c.json(machine satisfies Machine);
  });

  api.delete("/machines/:id", async (c) => {
    const id = c.req.param("id");
    const [machine] = await db.select().from(machines).where(eq(machines.id, id));
    if (!machine) throw new HttpError(404, "没有这台机器");
    if (machine.isHost) throw new HttpError(409, "主机是 server 自己这台机器，不能移除");

    hub.kick(id, REJECT_REASON.removed);
    // 这台机器的 `hello` 可能刚收到、还排在落库的队列里：等它写完再删，否则删掉之后又被写回来。
    await persist.settled();
    // 刚被标成失败的任务先把回复存下来：Bot 在群聊里说过的话删机器之后还留着。
    await jobs.settled();
    const owned = await db.select({ id: bots.id }).from(bots).where(eq(bots.machineId, id));
    // 上面的 Bot 由外键把 `machine_id` 置空，变成「没有机器」。
    await db.delete(machines).where(eq(machines.id, id));
    // 上面等待的时候它可能又用凭证连上了（握手鉴权读到的行还在）：行已经删掉，再断开一次，之后它的凭证不会再被接受。
    hub.kick(id, REJECT_REASON.removed);
    events.publish({ type: "changed", resource: "machines" });
    if (owned.length > 0) events.publish({ type: "changed", resource: "bots" });
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
