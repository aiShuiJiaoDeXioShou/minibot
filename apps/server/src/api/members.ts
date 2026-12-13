/** 成员的接口：`GET /members`。所有成员权限相同（PRD A-2），所以只有一个列表，没有角色和管理操作。 */
import type { Member } from "@minibot/protocol/api";
import { asc } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db.ts";
import { users } from "../schema.ts";
import type { ApiEnv } from "./http.ts";

/** 成员的接口，挂在 `/api` 下。 */
export function membersApi(db: Db) {
  const api = new Hono<ApiEnv>();

  api.get("/members", async (c) => {
    const rows = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .orderBy(asc(users.createdAt), asc(users.id));
    return c.json(rows satisfies Member[]);
  });

  return api;
}
