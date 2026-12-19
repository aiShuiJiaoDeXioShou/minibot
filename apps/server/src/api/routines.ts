/**
 * 例行任务的接口（PRD R-7）：`GET /bots/:id/routines` 列出、`PATCH /routines/:id` 启用停用、`DELETE /routines/:id` 删除、
 * `POST /routines/:id/trigger` 立即触发；成员不能新建和编辑，那只能由 Bot 用 `routine` 工具做。
 * 另有 webhook 的入口 `/hook/:token`（PRD R-4），不在 `/api` 下，不用登录：链接本身就是凭证。
 * 具体的事都在 `routines.ts`，这里只管请求和响应。
 *
 * webhook 的几个约定：GET 和 POST 都算触发，立即返回 202 和这次的触发标记，不等 Bot 做完；
 * 随机串不存在 404；例行任务被停用时 409（调用方看得到原因，监控系统一般也不会对 4xx 反复重试）；
 * 正文超过 `WEBHOOK_BODY_MAX` 时 413，不截断；HEAD 返回 405，不触发。
 */
import type { ApiError, Ok, Routine, TriggerResult } from "@minibot/protocol/api";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { WEBHOOK_BODY_MAX } from "../routines.ts";
import type { ApiContext, ApiEnv } from "#core/http/env.ts";
import type { ApiDeps } from "./http.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";
import { resolveServerUrl } from "#core/http/server-url.ts";

/** 例行任务的四个接口，挂在 `/api` 下。 */
export function routinesApi({ routines, serverUrl }: ApiDeps) {
  const api = new Hono<ApiEnv>();
  const base = (c: ApiContext) => resolveServerUrl(serverUrl, (name) => c.req.header(name));

  api.get("/bots/:id/routines", async (c) => {
    const list = await routines.list(c.req.param("id"), base(c));
    if (!list) throw new HttpError(404, "没有这个 Bot");
    return c.json(list satisfies Routine[]);
  });

  api.patch("/routines/:id", async (c) => {
    const body = await jsonBody(c);
    if (typeof body.enabled !== "boolean") throw new HttpError(400, "enabled 要是 true 或 false");
    const routine = await routines.setEnabled(c.req.param("id"), body.enabled, base(c));
    if (routine === "missing") throw new HttpError(404, "没有这条例行任务");
    if (routine === "expired")
      throw new HttpError(
        409,
        "这条一次性的例行任务时间已经过了，启用了也不会再触发。可以立即触发一次，或者删除它",
      );
    return c.json(routine satisfies Routine);
  });

  api.delete("/routines/:id", async (c) => {
    if (!(await routines.remove(c.req.param("id")))) throw new HttpError(404, "没有这条例行任务");
    return c.json({ ok: true } satisfies Ok);
  });

  api.post("/routines/:id/trigger", async (c) => {
    const fireId = await routines.trigger(c.req.param("id"));
    if (!fireId) throw new HttpError(404, "没有这条例行任务");
    return c.json({ fireId } satisfies TriggerResult);
  });

  return api;
}

const tooLarge = (c: ApiContext) =>
  c.json({ error: `请求的正文不能超过 ${WEBHOOK_BODY_MAX / 1024} KB` } satisfies ApiError, 413);

/** webhook 的入口 `/hook/:token`，挂在根路径下，不用登录。 */
export function hooksApi({ routines }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.on(
    ["GET", "POST"],
    "/hook/:token",
    bodyLimit({ maxSize: WEBHOOK_BODY_MAX, onError: tooLarge }),
    async (c) => {
      // Hono 把 HEAD 交给 GET 的路由。HEAD 多半是链接预览、探活，不算调用，也不触发。
      if (c.req.method === "HEAD") return c.body(null, 405);
      const url = new URL(c.req.url);
      const contentType = c.req.header("content-type");
      const result = await routines.hook(c.req.param("token"), {
        method: c.req.method,
        query: [...url.searchParams],
        ...(contentType && { contentType }),
        body: c.req.method === "POST" ? await c.req.text() : "",
      });
      if (result.kind === "missing") throw new HttpError(404, "没有这个 webhook");
      if (result.kind === "disabled")
        throw new HttpError(409, "这条例行任务已经停用，这次调用没有触发");
      return c.json({ fireId: result.fireId } satisfies TriggerResult, 202);
    },
  );

  return api;
}
