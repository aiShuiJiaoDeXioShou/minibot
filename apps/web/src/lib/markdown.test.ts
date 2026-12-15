import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBlocks, parseInline } from "./markdown.ts";

test("空行分隔段落，段内换行保留", () => {
  assert.deepEqual(parseBlocks("第一行\n第二行\n\n第二段"), [
    { kind: "paragraph", text: "第一行\n第二行" },
    { kind: "paragraph", text: "第二段" },
  ]);
});

test("列表、标题、代码块、表格", () => {
  const source = [
    "# 台账",
    "- nginx 1.24",
    "- 备份脚本",
    "1. 清理日志",
    "```",
    "df -h",
    "| 不是表格",
    "```",
    "| 分区 | 用量 |",
    "|---|---|",
    "| / | 61% |",
  ].join("\n");
  assert.deepEqual(parseBlocks(source), [
    { kind: "heading", text: "台账" },
    { kind: "list", ordered: false, items: ["nginx 1.24", "备份脚本"] },
    { kind: "list", ordered: true, items: ["清理日志"] },
    { kind: "code", text: "df -h\n| 不是表格" },
    { kind: "table", head: ["分区", "用量"], rows: [["/", "61%"]] },
  ]);
});

test("没写完的代码块读到最后", () => {
  assert.deepEqual(parseBlocks("```\ntail -f"), [{ kind: "code", text: "tail -f" }]);
});

test("行内的加粗、代码和提及", () => {
  assert.deepEqual(parseInline("@db-01 看看 **/var/log** 和 `df -h`，@财务电脑。"), [
    { kind: "mention", name: "db-01" },
    { kind: "text", text: " 看看 " },
    { kind: "bold", text: "/var/log" },
    { kind: "text", text: " 和 " },
    { kind: "code", text: "df -h" },
    { kind: "text", text: "，" },
    { kind: "mention", name: "财务电脑" },
    { kind: "text", text: "。" },
  ]);
});

test("加粗里可以有单个的 *，紧挨空白的 ** 不算加粗", () => {
  assert.deepEqual(parseInline("**每分钟一次（cron * * * * *）。** 和 **短**"), [
    { kind: "bold", text: "每分钟一次（cron * * * * *）。" },
    { kind: "text", text: " 和 " },
    { kind: "bold", text: "短" },
  ]);
  assert.deepEqual(parseInline("a ** b ** c"), [{ kind: "text", text: "a ** b ** c" }]);
});

test("邮箱里的 @ 不算提及", () => {
  assert.deepEqual(parseInline("发给 ops@example.com"), [
    { kind: "text", text: "发给 ops@example.com" },
  ]);
});
