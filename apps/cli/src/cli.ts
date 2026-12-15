#!/usr/bin/env node
/**
 * 命令行入口：按子命令加载对应的代码。各子命令分开加载，机器上跑 runner 时不会载入 server 和 pi 的代码。
 */
const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "server" && rest.includes("--install-service")) {
  const { installServerService } = await import("@minibot/server/service");
  process.exit(await installServerService(rest));
} else if (cmd === "server") await import("@minibot/server");
else if (cmd === "runner") await import("@minibot/runner");
else if (cmd === "auth") {
  const { runAuth } = await import("@minibot/server/auth");
  await runAuth(rest);
} else {
  console.error(`用法：
  minibot server [--install-service [--service-user 用户]]
  minibot runner --server URL --key 加入密钥 [--name 机器名] [--install-service [--service-user 用户]]
  minibot runner --version
  minibot auth login|logout <provider>
  minibot auth check --provider <provider>
加入密钥也可以用环境变量 MINIBOT_JOIN_KEY 给。server 的环境变量和完整的步骤见 docs/deploy.md。`);
  process.exit(1);
}
