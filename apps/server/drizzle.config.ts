// 只给 drizzle-kit 用：按 src/core/db/schema/ 里的表（index.ts 汇总）生成迁移 SQL 到 drizzle/（`pnpm --filter @minibot/server db:generate`）。
// 生成不需要连数据库；运行时执行迁移的是 src/core/db/client.ts，不读这个文件。
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/core/db/schema/index.ts",
  out: "./drizzle",
});
