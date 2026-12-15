import assert from "node:assert/strict";
import { test } from "node:test";
import { REJECTED_EXIT_CODE, runnerServiceSpec } from "./service.ts";

const base = {
  serverUrl: "http://10.0.0.2:3000",
  key: "k1",
  user: "deploy",
  command: ["/usr/bin/node", "/usr/lib/node_modules/@linghe28322/minibot/dist/cli.mjs", "runner"],
  rerun: [],
};

test("可执行文件：拷到固定位置，从那里启动，密钥不在启动命令里", () => {
  const spec = runnerServiceSpec({ ...base, executable: "/home/deploy/minibot-runner" });
  assert.deepEqual(spec.exec, ["/usr/local/bin/minibot-runner", "--server", base.serverUrl]);
  assert.deepEqual(spec.binary, {
    from: "/home/deploy/minibot-runner",
    to: "/usr/local/bin/minibot-runner",
  });
  assert.equal(spec.env.MINIBOT_JOIN_KEY, "k1");
  assert.ok(!spec.exec.includes("k1"));
  assert.equal(spec.keepChildren, true);
  assert.deepEqual(spec.noRestartExitCodes, [REJECTED_EXIT_CODE]);
});

test("用 Node 运行：启动命令是 Node 加入口文件，不拷文件", () => {
  const spec = runnerServiceSpec({ ...base, name: "机房 1 号", home: "/data/minibot" });
  assert.deepEqual(spec.exec, [...base.command, "--server", base.serverUrl, "--name", "机房 1 号"]);
  assert.equal(spec.binary, undefined);
  assert.equal(spec.env.MINIBOT_HOME, "/data/minibot");
});
