import assert from "node:assert/strict";
import { test } from "node:test";
import { addMachineCommands } from "./commands.ts";

test("加机器的两种命令都带上 server 地址和加入密钥", () => {
  const commands = addMachineCommands("http://192.168.1.10:3000", "7Q2M-K9XD");
  assert.equal(
    commands.binary,
    "minibot-runner \\\n  --server http://192.168.1.10:3000 \\\n  --key 7Q2M-K9XD \\\n  --install-service",
  );
  assert.equal(
    commands.npm,
    "npm i -g @linghe/minibot\nminibot runner \\\n  --server http://192.168.1.10:3000 \\\n  --key 7Q2M-K9XD \\\n  --install-service",
  );
});
