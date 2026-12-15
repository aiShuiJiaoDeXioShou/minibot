/**
 * 设置的接口：`GET /settings` 读，`PATCH /settings` 改默认模型和默认时区。存在 `settings` 表的那一行里。
 *
 * `joinKey` 和 `serverUrl` 只读，网页用它们拼加机器的命令（PRD D-5）：`joinKey` 是实际生效的那一把
 * （`ApiDeps.joinKey`），`serverUrl` 的来源见 `http.ts` 的 `resolveServerUrl`。
 * 默认时区改了之后，没写时区的例行任务跟着重排定时（`routines.timezoneChanged`）。
 * 默认模型只能选已接入的 provider 的模型；一旦选了就只能换，不能清空（退出 provider 时的清空在 `providers.ts` 里做）。
 */
import type { Settings, UpdateSettingsBody } from "@minibot/protocol/api";
import { Hono } from "hono";
import type { Models } from "../llm.ts";
import { settings } from "../schema.ts";
import { parseTimezone, readSettings } from "../settings.ts";
import {
  type ApiContext,
  type ApiDeps,
  type ApiEnv,
  HttpError,
  jsonBody,
  modelRef,
  resolveServerUrl,
} from "./http.ts";

async function parseUpdate(
  body: Record<string, unknown>,
  models: Models,
): Promise<UpdateSettingsBody> {
  const update: UpdateSettingsBody = {};
  if (body.defaultModel !== undefined)
    update.defaultModel = await modelRef(models, body.defaultModel);
  if (body.timezone !== undefined) {
    const timezone = typeof body.timezone === "string" ? parseTimezone(body.timezone.trim()) : "";
    if (!timezone) throw new HttpError(400, "时区要写 IANA 时区名，例如 Asia/Shanghai");
    update.timezone = timezone;
  }
  return update;
}

/** 设置的两个接口，挂在 `/api` 下。 */
export function settingsApi({ db, models, events, routines, joinKey, serverUrl }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  async function current(c: ApiContext): Promise<Settings> {
    const row = await readSettings(db);
    return {
      ...(row.defaultModel !== null && { defaultModel: row.defaultModel }),
      timezone: row.defaultTimezone,
      joinKey,
      serverUrl: resolveServerUrl(serverUrl, (name) => c.req.header(name)),
    };
  }

  api.get("/settings", async (c) => c.json((await current(c)) satisfies Settings));

  api.patch("/settings", async (c) => {
    const body = await parseUpdate(await jsonBody(c), models);
    if (body.defaultModel !== undefined || body.timezone !== undefined) {
      await readSettings(db);
      await db.update(settings).set({
        ...(body.defaultModel !== undefined && { defaultModel: body.defaultModel }),
        ...(body.timezone !== undefined && { defaultTimezone: body.timezone }),
      });
      events.publish({ type: "changed", resource: "settings" });
      // 没写时区的例行任务按团队默认时区算下次触发的时间。
      if (body.timezone !== undefined) await routines.timezoneChanged();
    }
    return c.json((await current(c)) satisfies Settings);
  });

  return api;
}
