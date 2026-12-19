/**
 * 连接（MCP）的接口（D5）：`GET /connections` 只读列出（不带凭证的值），`PUT /connections/:id/secrets/:name` 成员填凭证
 * （连接上唯一的写接口）。`mcp` 工具和连接工具的调用走 `call`，处理函数和与 MCP 服务的连接在 `../connections.ts`。
 * 凭证的值原样保存（不去首尾空白），不写进任何响应和日志。
 */
import type { Connection, Ok } from "@minibot/protocol/api";
import { Hono } from "hono";
import { SECRET_VALUE_MAX } from "../connections.ts";
import { type ApiDeps, text } from "./http.ts";
import { type ApiEnv, currentMember } from "#core/http/env.ts";
import { HttpError } from "#core/http/errors.ts";
import { jsonBody } from "#core/http/body.ts";

/** 连接的接口，挂在 `/api` 下。 */
export function connectionsApi({ connections }: ApiDeps) {
  const api = new Hono<ApiEnv>();

  api.get("/connections", async (c) => c.json((await connections.list()) satisfies Connection[]));

  api.put("/connections/:id/secrets/:name", async (c) => {
    const member = currentMember(c);
    const value = text(await jsonBody(c), "value", "凭证", { max: SECRET_VALUE_MAX, trim: false });
    const result = await connections.fillSecret(
      c.req.param("id"),
      c.req.param("name"),
      value,
      member.id,
    );
    if (result === "missing") throw new HttpError(404, "没有这条连接，可能已经被删了");
    if (result === "unreferenced") throw new HttpError(404, "这条连接已经不需要这个凭证了");
    return c.json({ ok: true } satisfies Ok);
  });

  return api;
}
