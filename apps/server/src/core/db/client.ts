/**
 * 数据库连接（PRD D-3）：用 `postgres` 驱动加 Drizzle 连 PostgreSQL，启动时检查能否连上、版本是否够，然后执行迁移。
 * 只有 server 连数据库，别的文件从这里拿 `Db` 和 `Executor`，不自己建连接。还有几个和 PostgreSQL 打交道的小工具：
 * 按字节排序（`byBytes`），从数据库报的错里取错误码（`pgErrorCode`）和违反的约束名（`pgConstraint`）。
 *
 * 迁移 SQL 由 drizzle-kit 按 `schema/` 里的表生成，放在 `apps/server/drizzle/`；发布后被拷到 bundle 旁边的 `drizzle/`。
 * 所以按本文件的位置找两处：旁边的 `./drizzle`（发布后，这个文件已经打进 bundle），`../../../drizzle`（从源码运行，
 * 就是 `apps/server/drizzle/`）。
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type ExtractTablesWithRelations, type SQL, sql as fragment } from "drizzle-orm";
import type { AnyPgColumn, PgDatabase, PgTransaction } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "#core/db/schema/index.ts";

/** 查询用的句柄。service 拿它开事务（`db.transaction`），不开事务时直接把它交给 repository 的函数查询。 */
export type Db = PgDatabase<PostgresJsQueryResultHKT, typeof schema>;

// 事务回调里拿到的 `tx`：能执行的查询和 `Db` 一样，提交还是回滚由开事务的一方决定。
type Transaction = PgTransaction<
  PostgresJsQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

/**
 * 执行查询的对象：`Db`，或者事务回调里的 `tx`。repository 的函数第一个参数收它，
 * 所以同一个函数既能单独执行，也能放进 service 开的事务里，和别的写入一起提交或回滚。
 */
export type Executor = Db | Transaction;

/** 一个已经检查过、迁移完的数据库。`close` 关掉全部连接，之后 `db` 不能再用。 */
export type Database = { db: Db; close: () => Promise<void> };

/**
 * 按字节顺序排一列文字（`order by … collate "C"`）。库的默认排序规则随操作系统和建库时的区域设置变
 * （Linux 上 `en_US.UTF-8` 会忽略大小写和连字符，macOS 上不会），名称、路径这类要有固定顺序的列用它。
 */
export function byBytes(column: AnyPgColumn): SQL {
  return fragment`${column} collate "C"`;
}

/**
 * 数据库拒绝了这次写入时，PostgreSQL 给的错误码（如 `23505` 是违反唯一约束，`23503` 是外键指向的行不存在）。
 * Drizzle 会把驱动的错误包一层放在 `cause` 里，所以顺着 `cause` 找。repository 用它把这类错误换成 `AppError`。
 * @returns 不是数据库报的错时返回 `undefined`
 */
export function pgErrorCode(error: unknown): string | undefined {
  for (let e = error; typeof e === "object" && e !== null; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return undefined;
}

/**
 * 数据库因为违反约束拒绝了这次写入时，那个约束的名字，如外键 `messages_channel_id_channels_id_fk`（名字见迁移 SQL）。
 * 一张表有几个外键时，repository 用它分清是哪一个。和 `pgErrorCode` 一样顺着 `cause` 找。
 * @returns 不是违反约束引起的错误时返回 `undefined`
 */
export function pgConstraint(error: unknown): string | undefined {
  for (let e = error; typeof e === "object" && e !== null; e = (e as { cause?: unknown }).cause) {
    const name = (e as { constraint_name?: unknown }).constraint_name;
    if (typeof name === "string") return name;
  }
  return undefined;
}

/** 数据库没准备好：`message` 是给部署的人看的中文说明，写了原因和怎么办。启动时遇到它就打印并退出。 */
export class DatabaseSetupError extends Error {}

const MIN_VERSION = 16;

const HOW_TO_SET = `minibot 需要 PostgreSQL ${MIN_VERSION} 或更高版本。装好并建一个空库后，用 DATABASE_URL 告诉 minibot 怎么连：
  DATABASE_URL=postgres://用户:密码@主机:5432/库名 minibot server`;

// 打印连接地址时去掉密码。
function redact(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = "***";
    return u.href;
  } catch {
    // 不是合法的地址，原样打印没有意义，也可能带着密码
    return "（DATABASE_URL 不是合法的地址）";
  }
}

// 按驱动和 PostgreSQL 给的错误码，说明最可能的原因和该做什么。
function connectHint(code: unknown): string {
  switch (code) {
    case "ECONNREFUSED":
    case "ENOTFOUND":
    case "EHOSTUNREACH":
    case "ETIMEDOUT":
    case "CONNECT_TIMEOUT":
      return "这个地址上没有 PostgreSQL 在监听。检查它是否已经启动，DATABASE_URL 里的主机和端口对不对。";
    case "28P01":
    case "28000":
      return "用户名或密码不对，或者 pg_hba.conf 不允许这个用户从这里连接。";
    case "3D000":
      return "这个库不存在。先建一个空库（createdb 库名），或者把 DATABASE_URL 改成已有的库。";
    default:
      return "检查 PostgreSQL 是否已经启动，DATABASE_URL 里的主机、端口、用户名、密码和库名对不对。";
  }
}

/**
 * 检查版本号够不够。
 * @param versionNum `server_version_num` 的值，如 `160004` 表示 16.4
 * @throws 低于 16 时抛 `DatabaseSetupError`
 */
export function assertVersion(versionNum: number): void {
  const major = Math.floor(versionNum / 10000);
  if (major >= MIN_VERSION) return;
  throw new DatabaseSetupError(
    `数据库的版本是 PostgreSQL ${major}，minibot 需要 ${MIN_VERSION} 或更高版本。\n请升级 PostgreSQL，或者把 DATABASE_URL 指向一个 ${MIN_VERSION} 以上的实例。`,
  );
}

/**
 * 连上数据库，检查版本，执行还没执行过的迁移。
 * @param url 连接地址，一般来自环境变量 `DATABASE_URL`
 * @throws 没给地址、连不上、版本低于 16、迁移失败时抛 `DatabaseSetupError`，这时已经没有打开的连接
 */
export async function openDatabase(url: string | undefined): Promise<Database> {
  if (!url) throw new DatabaseSetupError(`没有设置 DATABASE_URL。\n${HOW_TO_SET}`);
  let sql: postgres.Sql;
  try {
    // 迁移每次启动都会执行「如果不存在就创建」，PostgreSQL 为此发的提示不用打印。
    sql = postgres(url, { onnotice: false, connect_timeout: 10 });
  } catch (error) {
    throw new DatabaseSetupError(
      `DATABASE_URL 的格式不对：${(error as Error).message}\n${HOW_TO_SET}`,
    );
  }
  try {
    let versionNum: number;
    try {
      const rows = await sql`select current_setting('server_version_num')::int as v`;
      versionNum = rows[0]?.v;
    } catch (error) {
      const { code, message } = error as { code?: unknown; message: string };
      throw new DatabaseSetupError(
        `连不上数据库 ${redact(url)}：${message}\n${connectHint(code)}\n${HOW_TO_SET}`,
      );
    }
    assertVersion(versionNum);
    const db = drizzle(sql, { schema });
    const migrationsFolder = ["./drizzle", "../../../drizzle"]
      .map((path) => fileURLToPath(new URL(path, import.meta.url)))
      .find((dir) => existsSync(dir));
    if (!migrationsFolder)
      throw new DatabaseSetupError("找不到迁移文件（drizzle 目录）。安装包不完整，请重新安装。");
    try {
      await migrate(db, { migrationsFolder });
    } catch (error) {
      throw new DatabaseSetupError(
        `数据库迁移失败：${(error as Error).message}\n这个库里的表可能被别的程序改过。换一个空库，或者按上面的错误修复后重试。`,
      );
    }
    return { db, close: () => sql.end() };
  } catch (error) {
    await sql.end();
    throw error;
  }
}
