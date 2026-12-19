/**
 * 各个表文件共用的列写法：文本主键、带时区的时间、建立时间、二进制内容。只给 `core/db/schema/` 里的表文件用，
 * `index.ts` 不汇总这个文件（Drizzle 和 drizzle-kit 只要表）。
 */
import { randomUUID } from "node:crypto";
import { customType, text, timestamp } from "drizzle-orm/pg-core";

/** 文本主键，插入时不给就用 `randomUUID()` 生成。 */
export const id = () => text("id").primaryKey().$defaultFn(randomUUID);

/** 带时区的时间（`timestamptz`），读出来是 `Date`。 */
export const time = (name: string) => timestamp(name, { withTimezone: true });

/** 建立时间，插入时由数据库填当前时间。 */
export const createdAt = () => time("created_at").notNull().defaultNow();

/** 二进制内容（技能里的文件）。Drizzle 没有现成的 bytea 列，读写都是 Buffer。 */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
