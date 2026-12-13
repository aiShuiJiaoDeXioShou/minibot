/**
 * 机器的接口（PRD N-1）：`GET /machines` 列表、`PATCH /machines/:id` 改名、`DELETE /machines/:id` 移除。
 * 机器不由接口创建：runner 第一次连上时由 `persist.ts` 写进 `machines` 表。
 *
 * - `online` 和 `running` 来自 hub（内存里的连接和任务），不来自数据库；`lastRun` 来自 `runs` 表。
 * - 移除一台还连着的机器：先让 hub 用 `REJECT_CODE` 断开它（runner 收到后退出、不重连，原因写在它的日志里），
 *   再删数据库里的行。所以移除之后它不会自己再出现；有人在那台机器上重新启动 runner 时，它作为一台新机器重新加入，上面没有 Bot。
 * - 主机不能移除（PRD D-8）：server 会一直把主机 runner 拉起来，移除了也会马上回来。
 */
import type { Machine, Ok, RenameMachineBody, RunStatus } from "@minibot/protocol/api";
import { asc, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db.ts";
import type { Hub } from "../hub.ts";
import { bots, machines, runs } from "../schema.ts";
import { type ApiDeps, type ApiEnv, HttpError, jsonBody, text } from "./http.ts";

const NAME_MAX = 40;

// 数据库里的任务状态在接口里怎么显示：还是 `running`、而它所在的机器不在线时是「失联」（`lost`），其余原样。
function runStatus(status: Exclude<RunStatus, "lost">, online: boolean): RunStatus {
  return status === "running" && !online ? "lost" : status;
}

async function listMachines(db: Db, hub: Hub): Promise<Machine[]> {
  const rows = await db
    .select()
    .from(machines)
    .orderBy(desc(machines.isHost), asc(machines.createdAt), asc(machines.id));
  // 每台机器上最近开始的一次任务：任务记在 Bot 名下，经 Bot 找到机器。
  const last = await db
    .selectDistinctOn([bots.machineId], {
      machineId: bots.machineId,
      status: runs.status,
      startedAt: runs.startedAt,
    })
    .from(runs)
    .innerJoin(bots, eq(bots.id, runs.botId))
    .orderBy(bots.machineId, desc(runs.startedAt));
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
        lastRun: { status: runStatus(lastRun.status, online), at: lastRun.startedAt.getTime() },
      }),
    };
  });
}

/** 机器的三个接口，挂在 `/api` 下。 */
export function machinesApi({ db, hub, events, persist }: ApiDeps) {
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

    hub.kick(id, "这台机器已经从 minibot 里移除。要重新加入，再启动一次 runner");
    // 这台机器的 `hello` 可能刚收到、还排在落库的队列里：等它写完再删，否则删掉之后又被写回来。
    await persist.settled();
    const owned = await db.select({ id: bots.id }).from(bots).where(eq(bots.machineId, id));
    // 上面的 Bot 连同它们的对话、任务、例行任务由外键级联删除。
    await db.delete(machines).where(eq(machines.id, id));
    events.publish({ type: "changed", resource: "machines" });
    if (owned.length > 0) {
      events.publish({ type: "changed", resource: "bots" });
      events.publish({ type: "changed", resource: "chats" });
    }
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
