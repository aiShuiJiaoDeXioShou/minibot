/**
 * 主机 Bot（PRD D-4、D-8）：首次访问完成初始化时，自动在主机那台机器上建一个叫「主机」的 Bot，只建这一次。
 * 建过之后它就是普通 Bot，可以改名、删除，删了不会再建：是否建过记在 `settings.host_bot_created`。
 *
 * 要同时满足两个条件才建：已经有第一个账号，主机 runner 已经连上过（`machines` 表里有主机）。哪个先发生不一定，
 * 所以两处各调用一次 `ensureHostBot`：建第一个账号之后（`api/session.ts`），主机的 `hello` 落库之后（`persist.ts`）。
 */
import { eq, sql } from "drizzle-orm";
import type { Db } from "#core/db/client.ts";
import { bots, channels, machines, settings, users } from "#core/db/schema/index.ts";

const HOST_BOT_NAME = "主机";

/**
 * 条件满足而且还没建过时，建主机 Bot 和它自己的对话。可以重复调用、同时调用：整个过程在一个事务里，
 * 先锁住 `settings` 那一行，后到的调用等前一个结束后看到「已经建过」，所以不会建出两个。
 * @returns 这一次调用是否建了 Bot。条件还不满足、已经建过、`settings` 那一行还没有时返回 `false`
 * @throws 数据库出错时抛出，这时什么都没建，下次调用会再试
 */
export function ensureHostBot(db: Db): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ created: settings.hostBotCreated })
      .from(settings)
      .where(eq(settings.id, 1))
      .for("update");
    if (!row || row.created) return false;
    const [user] = await tx.select({ id: users.id }).from(users).limit(1);
    const [host] = await tx
      .select({ id: machines.id })
      .from(machines)
      .where(eq(machines.isHost, true))
      .limit(1);
    if (!user || !host) return false;

    // 「主机」这个名字可能已经被成员建的 Bot 占了（账号先建好、主机 runner 过了很久才第一次连上），这时在后面加序号。
    const taken = await tx.select({ name: sql<string>`lower(${bots.name})` }).from(bots);
    const names = new Set(taken.map((bot) => bot.name));
    let name = HOST_BOT_NAME;
    for (let n = 2; names.has(name.toLowerCase()); n += 1) name = `${HOST_BOT_NAME} ${n}`;

    const [bot] = await tx
      .insert(bots)
      .values({ name, machineId: host.id })
      .returning({ id: bots.id });
    await tx.insert(channels).values({ botId: bot!.id });
    await tx.update(settings).set({ hostBotCreated: true }).where(eq(settings.id, 1));
    return true;
  });
}
