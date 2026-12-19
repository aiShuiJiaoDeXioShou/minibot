/**
 * 只给测试用：每个测试文件一个临时数据库。正式代码不引用。
 *
 * 临时数据库建在 `DATABASE_URL` 指向的那个 PostgreSQL 实例上，名字是 `minibot_test_<时间>_<随机串>`，
 * 所以同时跑的测试文件、别的检出里同时在跑的测试互不影响；测试结束后删掉。进程被强行结束时删不掉，
 * 下一次跑测试会顺手删掉一小时以前留下的。没有 `DATABASE_URL` 时这些测试要跳过，写法见 `useTestDatabase`。
 */
import { randomBytes } from "node:crypto";
import { after, before } from "node:test";
import postgres from "postgres";
import { type Database, type Db, openDatabase } from "#core/db/client.ts";

const adminUrl = process.env.DATABASE_URL;
const PREFIX = "minibot_test_";
const STALE_AFTER = 3600_000;

/**
 * 需要数据库的测试写在 `describe("…", { skip: skipWithoutDatabase }, () => { … })` 里：
 * 没有 `DATABASE_URL` 时整组跳过，测试报告里会写明原因，不会假装通过。
 */
export const skipWithoutDatabase: string | false = adminUrl
  ? false
  : "没有设置 DATABASE_URL，需要数据库的测试没有运行";

async function asAdmin(run: (sql: postgres.Sql) => Promise<void>): Promise<void> {
  const sql = postgres(adminUrl!, { max: 1, onnotice: false });
  try {
    await run(sql);
  } finally {
    await sql.end();
  }
}

function ready<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("临时数据库还没建好：只能在 test 里用");
  return value;
}

/**
 * 给所在的 `describe` 建一个临时数据库：开始前建库并执行迁移，全部测试结束后删库。在 `describe` 的回调里调用一次，
 * 这一组里的测试共用它，测试之间的数据不会自动清掉。
 * @returns 只能在 `test` 里读的 `db`（Drizzle 句柄）和 `url`（这个临时库的连接地址）
 */
export function useTestDatabase(): { readonly db: Db; readonly url: string } {
  const name = `${PREFIX}${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
  let database: Database | undefined;
  let url: string | undefined;

  before(async () => {
    if (!adminUrl) return;
    await asAdmin(async (sql) => {
      const old = await sql`select datname from pg_database where datname like ${`${PREFIX}%`}`;
      for (const { datname } of old) {
        const createdAt = Number.parseInt(String(datname).slice(PREFIX.length).split("_")[0]!, 36);
        if (Date.now() - createdAt < STALE_AFTER) continue;
        // 别的测试进程可能同时在删同一个残留的库，删不掉不影响这次测试
        await sql.unsafe(`drop database if exists "${datname}" with (force)`).catch(() => {});
      }
      // template0 不接受连接，以它为模板不会因为「模板库正被别人使用」而失败。
      await sql.unsafe(`create database "${name}" template template0`);
    });
    const target = new URL(adminUrl);
    target.pathname = `/${name}`;
    url = target.href;
    database = await openDatabase(url);
  });

  after(async () => {
    await database?.close();
    if (url)
      await asAdmin((sql) => sql.unsafe(`drop database if exists "${name}" with (force)`).then());
  });

  return {
    get db() {
      return ready(database).db;
    },
    get url() {
      return ready(url);
    },
  };
}
