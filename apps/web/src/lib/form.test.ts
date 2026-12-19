import assert from "node:assert/strict";
import { test } from "node:test";
import { createBotBodySchema, sendMessageBodySchema } from "@minibot/protocol/api";
import { schemaProblem } from "./form.ts";

test("schemaProblem 合格时没有原因，schema 会去掉首尾空白的字段不用先去掉", () => {
  const name = createBotBodySchema.shape.name;
  assert.equal(schemaProblem(name, "备份助手"), undefined);
  assert.equal(schemaProblem(name, " 备份助手\n"), undefined);
  assert.equal(schemaProblem(name, "  "), "请填写名称");
});

test("schemaProblem 和 server 一样只取第一条原因", () => {
  // 41 个 @：太长、有 @ 两条原因，先报太长。
  assert.equal(
    schemaProblem(createBotBodySchema.shape.name, "@".repeat(41)),
    "名称不能超过 40 个字符",
  );
  // 整个请求体：按 schema 里字段的先后，附件先于文字。
  assert.equal(
    schemaProblem(sendMessageBodySchema, { text: "x".repeat(20_001), attachments: ["f1", "f1"] }),
    "附件里有重复的文件",
  );
  assert.equal(
    schemaProblem(sendMessageBodySchema, { text: "x".repeat(20_001) }),
    "消息不能超过 20000 个字符",
  );
});
