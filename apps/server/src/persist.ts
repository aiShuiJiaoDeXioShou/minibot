/**
 * 把 runner 报上来的事写进数据库，并通知网页：机器连上和断开（`machines` 表）、任务结束时带回的台账副本和 Bot 记忆（主本在 server，D1）。
 * 返回的回调直接填进 `createHub` 的 `HubOptions`；任务（`runs`）和消息的落库不在这里。
 *
 * 回调都立即返回，真正的写库排进一条队列，按 runner 消息到达的先后一条一条执行：这样「连上」一定先于它之后的「断开」写完，
 * hub 处理 runner 的消息也不用等数据库。某一条失败时只打印，不影响后面的，也不会让进程退出。
 *
 * 机器表里的行由握手鉴权（`machine-auth.ts`）在新机器加入时插入，这里只更新已有的行：机器在连上之后被移除了，就不再写回来。
 */
import type { Hello } from "@minibot/protocol";
import { and, eq } from "drizzle-orm";
import type { Db } from "#core/db/client.ts";
import type { Events } from "#core/ws/events.ts";
import { ensureHostBot } from "./host-bot.ts";
import { bots, machines, runs } from "#core/db/schema/index.ts";

/** runner 上报内容的落库，见 `createPersist`。 */
export type Persist = ReturnType<typeof createPersist>;

/**
 * 创建落库的回调。
 * @param events 写完之后往网页发 `machine` 和 `changed` 事件
 */
export function createPersist(db: Db, events: Events) {
  let tail: Promise<void> = Promise.resolve();
  const enqueue = (what: string, work: () => Promise<void>) => {
    tail = tail.then(work).catch((error: unknown) => console.error(`${what}失败：`, error));
  };

  async function saveHello(hello: Hello, at: Date) {
    const id = hello.machineId;
    const facts = {
      os: hello.os,
      arch: hello.arch,
      runnerVersion: hello.version,
      ledger: hello.ledger,
      ledgerSyncedAt: at,
      lastSeenAt: at,
    };
    const listChanged = await db.transaction(async (tx) => {
      const [known] = await tx.select().from(machines).where(eq(machines.id, id));
      if (!known) return undefined;
      await tx.update(machines).set(facts).where(eq(machines.id, id));
      return !(
        known.os === facts.os &&
        known.arch === facts.arch &&
        known.runnerVersion === facts.runnerVersion &&
        known.ledger === facts.ledger
      );
    });
    // 这台机器在握手之后、写库之前被移除了：不再写回来，也不通知上线。
    if (listChanged === undefined) return;
    if (listChanged) events.publish({ type: "changed", resource: "machines" });
    events.publish({ type: "machine", machineId: id, online: true, lastSeenAt: at.getTime() });
  }

  return {
    /**
     * 填给 `HubOptions.onConnect`：更新这台机器报上来的系统、版本、台账和在线时间，发 `machine` 上线事件；是主机时顺带检查要不要建主机 Bot。
     * `hello.host` 要是握手鉴权核对过的（hub 交出来的就是）。
     */
    connected(hello: Hello): void {
      const at = new Date();
      enqueue(`登记机器 ${hello.machineId} `, () => saveHello(hello, at));
      if (!hello.host) return;
      enqueue("建主机 Bot ", async () => {
        if (!(await ensureHostBot(db))) return;
        events.publish({ type: "changed", resource: "bots" });
        events.publish({ type: "changed", resource: "chats" });
      });
    },

    /** 填给 `HubOptions.onDisconnect`：更新最后在线时间，发 `machine` 下线事件。机器已经被移除时什么都不做。 */
    disconnected(machineId: string): void {
      const at = new Date();
      enqueue(`记录机器 ${machineId} 断开`, async () => {
        const rows = await db
          .update(machines)
          .set({ lastSeenAt: at })
          .where(eq(machines.id, machineId))
          .returning({ id: machines.id });
        if (rows.length > 0)
          events.publish({ type: "machine", machineId, online: false, lastSeenAt: at.getTime() });
      });
    },

    /** 填给 `HubOptions.onLedger`：保存台账副本和同步时间，发 `changed: machines`。 */
    ledger(machineId: string, ledger: string): void {
      const at = new Date();
      enqueue(`保存机器 ${machineId} 的台账`, async () => {
        const rows = await db
          .update(machines)
          .set({ ledger, ledgerSyncedAt: at })
          .where(eq(machines.id, machineId))
          .returning({ id: machines.id });
        if (rows.length > 0) events.publish({ type: "changed", resource: "machines" });
      });
    },

    /** 填给 `HubOptions.onMemory`：保存 Bot 记忆全文和改动时间，发 `changed: bots`。Bot 已经被删除时什么都不做。 */
    memory(botId: string, memory: string): void {
      const at = new Date();
      enqueue(`保存 Bot ${botId} 的记忆`, async () => {
        const rows = await db
          .update(bots)
          .set({ memory, memoryUpdatedAt: at })
          .where(eq(bots.id, botId))
          .returning({ id: bots.id });
        if (rows.length > 0) events.publish({ type: "changed", resource: "bots" });
      });
    },

    /**
     * 填给 `HubOptions.onLateMemory`：按任务 id 找到它的 Bot，保存带回的记忆，同 `memory`。
     * 任务或 Bot 已经被删除、任务不是在 `machineId` 这台机器上执行的时候什么都不做。
     */
    lateMemory(jobId: string, memory: string, machineId: string): void {
      const at = new Date();
      enqueue(`保存任务 ${jobId} 带回的 Bot 记忆`, async () => {
        const rows = await db
          .update(bots)
          .set({ memory, memoryUpdatedAt: at })
          .where(
            eq(
              bots.id,
              db
                .select({ id: runs.botId })
                .from(runs)
                .where(and(eq(runs.id, jobId), eq(runs.machineId, machineId))),
            ),
          )
          .returning({ id: bots.id });
        if (rows.length > 0) events.publish({ type: "changed", resource: "bots" });
      });
    },

    /**
     * 等到调用这一刻已经排进队列的写库都执行完。移除机器前用它，免得删掉之后又被排在前面的「连上」写回来；测试里用它等落库完成。
     * 不会失败：队列里某一条出错只打印。
     */
    settled: (): Promise<void> => tail,
  };
}
