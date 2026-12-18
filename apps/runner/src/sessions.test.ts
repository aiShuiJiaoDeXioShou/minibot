import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// home.ts 在加载时读取 MINIBOT_HOME，必须在导入前设置。
process.env.MINIBOT_HOME = mkdtempSync(join(tmpdir(), "minibot-sessions-"));
const { DROPPED_IMAGE_TEXT, KEPT_IMAGES, openSession, planCompaction } =
  await import("./sessions.ts");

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

test("读回会话时只留最近的几张图片，更早的换成一行说明；文件里的原图不动", async () => {
  const s = await openSession("b1", "imgs");
  const image = (n: number) => ({ type: "image", data: `img${n}`, mimeType: "image/png" });
  const total = KEPT_IMAGES + 2;
  for (let n = 0; n < total; n++)
    await s.append({
      role: "user",
      content: [{ type: "text", text: `第 ${n} 张` }, image(n)],
    } as never);
  const back = (await openSession("b1", "imgs")).messages as {
    content: { type: string; data?: string; text?: string }[];
  }[];
  const kinds = back.map((m) => m.content[1]!.type);
  assert.deepEqual(kinds, [...Array(2).fill("text"), ...Array(KEPT_IMAGES).fill("image")]);
  assert.equal(back[0]!.content[1]!.text, DROPPED_IMAGE_TEXT);
  assert.equal(back.at(-1)!.content[1]!.data, `img${total - 1}`);
  // 再打开一次，原图还在文件里，结果一样。
  const again = (await openSession("b1", "imgs")).messages as { content: { type: string }[] }[];
  assert.deepEqual(
    again.map((m) => m.content[1]!.type),
    kinds,
  );
});

test("换过图片的消息作为保留的第一条时，压缩记下的行号仍然对", async () => {
  const s = await openSession("b1", "imgs2");
  const image = { type: "image", data: "x", mimeType: "image/png" };
  for (let n = 0; n < KEPT_IMAGES + 3; n++)
    await s.append({ role: "user", content: [{ type: "text", text: `${n}` }, image] } as never);
  const reopened = await openSession("b1", "imgs2");
  await reopened.compact("摘要", reopened.messages[1]!);
  const after = (await openSession("b1", "imgs2")).messages as { content: unknown }[];
  // 摘要 + 从第 1 条起的 KEPT_IMAGES + 2 条。
  assert.equal(after.length, 1 + KEPT_IMAGES + 2);
});
