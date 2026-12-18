import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// home.ts 在加载时读取 MINIBOT_HOME，必须在导入前设置。
process.env.MINIBOT_HOME = mkdtempSync(join(tmpdir(), "minibot-sessions-"));
const { openSession, planCompaction } = await import("./sessions.ts");

const msg = (role: string, size = 10) => ({ role, content: "x".repeat(size) });

test("会话追加后能读回，压缩后只读回摘要和保留的消息", async () => {
  const s = await openSession("b1", "t1");
  assert.deepEqual(s.messages, []);
  const [a, b, c] = [msg("user"), msg("assistant"), msg("user")];
  for (const m of [a, b, c]) await s.append(m);
  assert.deepEqual((await openSession("b1", "t1")).messages, [a, b, c]);

  await s.compact("之前查过磁盘", c);
  const d = msg("assistant");
  await s.append(d);
  const reopened = await openSession("b1", "t1");
  assert.equal(reopened.messages.length, 3);
  assert.match(JSON.stringify(reopened.messages[0]), /之前查过磁盘/);
  assert.deepEqual(reopened.messages.slice(1), [c, d]);

  // 读回的消息再压缩一次，firstKept 指向读回的那条。
  await reopened.compact("第二次摘要", reopened.messages[2]);
  const again = await openSession("b1", "t1");
  assert.deepEqual(again.messages.slice(1), [d]);
});

test("planCompaction 没超过阈值时不压缩，切点不落在工具结果上", () => {
  const small = [msg("system"), msg("user"), msg("assistant")];
  assert.equal(planCompaction(small, 10_000), undefined);

  // 每条约 100 token，共 10 条，上下文 1000：超过 750，保留不超过 300 的尾部。
  const big = [
    msg("system", 400),
    msg("user", 400),
    msg("assistant", 400),
    msg("toolResult", 400),
    msg("assistant", 400),
    msg("toolResult", 400),
    msg("user", 400),
    msg("assistant", 400),
    msg("toolResult", 400),
    msg("toolResult", 400),
  ];
  const cut = planCompaction(big, 1000);
  assert.ok(cut !== undefined && cut > 1);
  assert.notEqual(big[cut]?.role, "toolResult");
});

test("planCompaction 图片按固定的 token 数算，不按 base64 的长度", () => {
  const image = { type: "image", data: "A".repeat(4_000_000), mimeType: "image/png" };
  const withImage = [
    msg("system"),
    { role: "user", content: [{ type: "text", text: "看看这张截图" }, image] },
  ];
  assert.equal(planCompaction(withImage, 128_000), undefined);
  // 图片本身也占地方：上下文很小时照样会压缩。
  assert.notEqual(planCompaction([...withImage, msg("assistant")], 2000), undefined);
});
