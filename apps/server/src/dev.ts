/**
 * M0 用的开发接口，只在设置了 `MINIBOT_DEV=1` 时挂载：不经过数据库和网页，直接下发任务、查看结果、插话和停止，
 * 用来验证 runner 和模型转发。接上对话和数据库（M1）后删掉这个文件。
 */
import type { Hono } from "hono";
import type { Hub } from "./hub.ts";
import { findJobModel, type Models } from "./llm.ts";

/**
 * 挂载 `/dev/*`：
 * - `GET /dev/machines`：在线的机器
 * - `POST /dev/job`：`{ model: "provider/id", prompt, machineId?, botId?, botName?, sessionId?, memory? }`，返回 `{ jobId }`；
 *   不写 `machineId` 时用第一台在线的机器
 * - `GET /dev/jobs/:id`：任务状态和回复（不含令牌）
 * - `POST /dev/jobs/:id/steer`（`{ text }`）、`POST /dev/jobs/:id/abort`
 */
export function mountDev(app: Hono, hub: Hub, models: Models) {
  app.get("/dev/machines", (c) => c.json(hub.machines().map(({ key: _key, ...m }) => m)));
  app.post("/dev/job", async (c) => {
    const body = await c.req
      .json<Record<string, unknown>>()
      .catch(() => ({}) as Record<string, unknown>);
    if (typeof body.prompt !== "string" || typeof body.model !== "string")
      return c.text("需要 prompt 和 model（provider/id）", 400);
    const model = findJobModel(models, body.model);
    if (!model) return c.text(`server 上没有模型 ${body.model}`, 400);
    const machineId =
      typeof body.machineId === "string" ? body.machineId : hub.machines()[0]?.machineId;
    const botId = String(body.botId ?? "dev");
    const jobId =
      machineId &&
      hub.startJob({
        machineId,
        sessionId: String(body.sessionId ?? "dev"),
        bot: {
          id: botId,
          name: String(body.botName ?? botId),
          prompt: String(body.botPrompt ?? ""),
        },
        model,
        memory: String(body.memory ?? ""),
        prompt: body.prompt,
      });
    return jobId ? c.json({ jobId }) : c.text("机器离线", 409);
  });
  app.get("/dev/jobs/:id", (c) => {
    const job = hub.job(c.req.param("id"));
    if (!job) return c.notFound();
    const { token: _token, ...rest } = job;
    return c.json(rest);
  });
  app.post("/dev/jobs/:id/steer", async (c) => {
    const { text } = await c.req
      .json<Record<string, unknown>>()
      .catch(() => ({}) as Record<string, unknown>);
    if (typeof text !== "string") return c.text("需要 text", 400);
    return c.json({ ok: hub.control(c.req.param("id"), { type: "steer", text }) });
  });
  app.post("/dev/jobs/:id/abort", (c) =>
    c.json({ ok: hub.control(c.req.param("id"), { type: "abort" }) }),
  );
}
