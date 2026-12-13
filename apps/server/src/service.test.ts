import assert from "node:assert/strict";
import { test } from "node:test";
import { serverServiceSpec } from "./service.ts";

test("server 的服务设置：抄环境变量，必须有 DATABASE_URL，等数据库先启动", () => {
  const command = ["/usr/bin/node", "/usr/lib/node_modules/@linghe/minibot/dist/cli.mjs", "server"];
  const env = { DATABASE_URL: "postgres://db/minibot", PORT: "8080", OPENCODE_API_KEY: "sk-1" };
  const spec = serverServiceSpec(command, "deploy", env, []);
  assert.equal(spec.name, "minibot-server");
  assert.deepEqual(spec.exec, command);
  assert.deepEqual(spec.env, {
    DATABASE_URL: "postgres://db/minibot",
    PORT: "8080",
    MINIBOT_HOME: undefined,
    MINIBOT_JOIN_KEY: undefined,
  });
  assert.deepEqual(Object.keys(spec.required), ["DATABASE_URL"]);
  assert.deepEqual(spec.after, ["postgresql.service"]);
  assert.equal(spec.keepChildren, false);
});
