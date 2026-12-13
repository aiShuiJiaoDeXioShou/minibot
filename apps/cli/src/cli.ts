#!/usr/bin/env node
/** 命令行入口：按子命令加载 server 或 runner。两者分开加载，机器上跑 runner 时不会载入 server 的代码。 */
const cmd = process.argv[2];
if (cmd === "server") await import("@minibot/server");
else if (cmd === "runner") await import("@minibot/runner");
else {
  console.error("用法：minibot server | minibot runner --server URL --key 加入密钥");
  process.exit(1);
}
