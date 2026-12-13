/**
 * 团队记忆的接口（PRD K-1）：`GET /memory` 读全文，`PUT /memory` 整份覆盖。存在 `settings` 表的那一行里。
 *
 * 内容原样保存，不去首尾空白。PRD 不限制团队记忆的大小；这里的上限（100 万个字符）只为挡住误传进来的大文件，
 * 因为它会随每个任务整份发给 runner。两个人同时编辑时后保存的覆盖先保存的。
 */
import type { TeamMemory } from "@minibot/protocol/api";
import { Hono } from "hono";
import { settings } from "../schema.ts";
import { readSettings } from "../settings.ts";
import { type ApiDeps, type ApiEnv, jsonBody, text } from "./http.ts";

const TEXT_MAX = 1_000_000;

/** 团队记忆的两个接口，挂在 `/api` 下。 */
export function memoryApi({ db, events }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/memory", async (c) => {
    const row = await readSettings(db);
    return c.json({ text: row.teamMemory } satisfies TeamMemory);
  });

  api.put("/memory", async (c) => {
    const body: TeamMemory = {
      text: text(await jsonBody(c), "text", "团队记忆", { min: 0, max: TEXT_MAX, trim: false }),
    };
    await readSettings(db);
    await db.update(settings).set({ teamMemory: body.text });
    events.publish({ type: "changed", resource: "memory" });
    return c.json(body satisfies TeamMemory);
  });

  return api;
}
