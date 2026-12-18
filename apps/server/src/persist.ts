/**
 * 把 runner 报上来的事写进数据库，并通知网页：机器连上和断开（`machines` 表）、任务结束时带回的台账副本和 Bot 记忆（主本在 server，D1）。
 * 返回的回调直接填进 `createHub` 的 `HubOptions`；任务（`runs`）和消息的落库不在这里。
 *
 * 回调都立即返回，真正的写库排进一条队列，按 runner 消息到达的先后一条一条执行：这样「连上」一定先于它之后的「断开」写完，
 * hub 处理 runner 的消息也不用等数据库。某一条失败时只打印，不影响后面的，也不会让进程退出。
 *
 * 主机换了机器 id 的处理（主机的数据目录被清掉、换了运行 server 的系统用户或 `MINIBOT_HOME` 之后，主机 runner 会生成一个新 id）：
 * 主机指的是 server 自己那台机器，同一时间只有一台。带着 `host` 的 `hello` 用新 id 连上时，表里原来那台主机被新的这台接替：
 * 它上面的 Bot 改挂到新的这台上，成员给它改过的名称带过来，原来那一行删掉。这样机器列表里不会留下一台永远离线又不能移除的「主机」，
 * Bot 和它们的对话也还能接着用（机器本地的会话文件和 Bot 记忆已经随数据目录没了，server 上的副本还在）。
 */
import type { Hello } from "@minibot/protocol";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "./db.ts";
import type { Events } from "./events.ts";
import { ensureHostBot } from "./host-bot.ts";
import { bots, machines, runs } from "./schema.ts";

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
      isHost: hello.host,
      ledger: hello.ledger,
      ledgerSyncedAt: at,
      lastSeenAt: at,
    };
    const result = await db.transaction(async (tx) => {
      const [known] = await tx.select().from(machines).where(eq(machines.id, id));
      const replaced = hello.host
        ? await tx
            .select({ id: machines.id, name: machines.name })
            .from(machines)
            .where(and(eq(machines.isHost, true), ne(machines.id, id)))
        : [];
      // 名称只在第一次见到这台机器时写：之后成员可能在网页上改过名，runner 每次报的还是启动参数里的那个。
      if (known) await tx.update(machines).set(facts).where(eq(machines.id, id));
      else
        await tx.insert(machines).values({ id, name: replaced[0]?.name ?? hello.name, ...facts });
      let movedBots = 0;
      if (replaced.length > 0) {
        const old = replaced.map((machine) => machine.id);
        const moved = await tx
          .update(bots)
          .set({ machineId: id })
          .where(inArray(bots.machineId, old))
          .returning({ id: bots.id });
        movedBots = moved.length;
        await tx.delete(machines).where(inArray(machines.id, old));
      }
      const same =
        known &&
        replaced.length === 0 &&
        known.os === facts.os &&
        known.arch === facts.arch &&
        known.runnerVersion === facts.runnerVersion &&
        known.isHost === facts.isHost &&
        known.ledger === facts.ledger;
      return { listChanged: !same, movedBots };
    });
    // 新机器要先让网页取到列表，再告诉它上线了。
    if (result.listChanged) events.publish({ type: "changed", resource: "machines" });
    if (result.movedBots > 0) events.publish({ type: "changed", resource: "bots" });
    events.publish({ type: "machine", machineId: id, online: true, lastSeenAt: at.getTime() });
  }

  return {
    /** 填给 `HubOptions.onConnect`：登记或更新这台机器，发 `machine` 上线事件；是主机时顺带检查要不要建主机 Bot。 */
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
