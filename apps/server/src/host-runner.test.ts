import assert from "node:assert/strict";
import { test } from "node:test";
import { hostRunnerEnv, hostRunnerExecArgv } from "./host-runner.ts";

test("主机 runner 的 Node 参数：去掉 --watch 和 --env-file 的各种写法", () => {
  assert.deepEqual(
    hostRunnerExecArgv([
      "--env-file-if-exists=.env",
      "--watch",
      "--env-file=.env.local",
      "--env-file",
      "/etc/minibot/server.env",
      "--watch-path=apps",
      "--enable-source-maps",
      "--env-file-if-exists",
      ".env",
      "--max-old-space-size=512",
    ]),
    ["--enable-source-maps", "--max-old-space-size=512"],
  );
  assert.deepEqual(hostRunnerExecArgv([]), []);
});

test("主机 runner 的环境变量：去掉数据库地址和模型凭证，其余照常继承", () => {
  const env = {
    PATH: "/usr/bin",
    HOME: "/home/minibot",
    LANG: "zh_CN.UTF-8",
    MINIBOT_HOME: "/data/minibot",
    HTTPS_PROXY: "http://proxy:8080",
    DATABASE_URL: "postgres://minibot:secret@localhost/minibot",
    OPENCODE_API_KEY: "sk-1",
    ANTHROPIC_API_KEY: "sk-2",
  };
  const child = hostRunnerEnv(env, ["OPENCODE_API_KEY", "ANTHROPIC_API_KEY", "NOT_SET"]);
  assert.deepEqual(child, {
    PATH: "/usr/bin",
    HOME: "/home/minibot",
    LANG: "zh_CN.UTF-8",
    MINIBOT_HOME: "/data/minibot",
    HTTPS_PROXY: "http://proxy:8080",
  });
  // 不改传进来的对象。
  assert.equal(env.DATABASE_URL, "postgres://minibot:secret@localhost/minibot");
});
