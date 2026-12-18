import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part } from "@minibot/protocol/api";
import { segmentParts, stepText, workSummary, type ToolPart } from "./work-log.ts";

const tool = (id: string, rest: Partial<ToolPart> = {}): ToolPart => ({
  kind: "tool",
  id,
  tool: "bash",
  target: "df -h",
  state: "ok",
  ...rest,
});

test("连续的工具调用合成一段，文字把它们隔开", () => {
  const parts: Part[] = [
    { kind: "text", text: "先看看" },
    tool("a"),
    tool("b", { tool: "read", target: "/etc/hosts" }),
    { kind: "text", text: "再看看" },
    tool("c"),
  ];
  const segs = segmentParts(parts);
  assert.deepEqual(
    segs.map((s) => (s.kind === "work" ? s.steps.map((p) => p.id) : s.index)),
    [0, ["a", "b"], 3, ["c"]],
  );
});

test("显示成事件行或成果卡片的工具调用不进工作记录", () => {
  const parts: Part[] = [
    tool("a"),
    tool("r", {
      tool: "routine",
      target: "每日巡检",
      routine: { action: "create", name: "每日巡检" },
    }),
    tool("b"),
    tool("d", { tool: "deliver", target: "report.md" }),
    {
      kind: "deliverable",
      deliverableId: "f1",
      toolCallId: "d",
    } as Extract<Part, { kind: "deliverable" }>,
  ];
  const segs = segmentParts(parts);
  assert.deepEqual(
    segs.map((s) => s.kind),
    ["work", "part", "work", "part", "part"],
  );
});

test("摘要按类型统计，同一个文件只算一次", () => {
  const s = workSummary([
    tool("a"),
    tool("b", { state: "error" }),
    tool("c", { tool: "read", target: "/a" }),
    tool("d", { tool: "read", target: "/a" }),
    tool("e", { tool: "edit", target: "/b" }),
    tool("f", { tool: "write", target: "/b" }),
    tool("g", { tool: "skill", target: "list", state: "running" }),
  ]);
  assert.deepEqual(s, {
    text: "已运行 2 条命令，已读取 1 个文件，已修改 1 个文件，已调用 1 次工具",
    failed: 1,
    running: true,
  });
});

test("一步的文字：命令原样，别的工具前面带工具名，连接工具写连接和工具", () => {
  assert.deepEqual(stepText(tool("a")), { label: "df -h", full: "df -h" });
  assert.equal(
    stepText(tool("b", { tool: "read", target: "/etc/hosts" })).label,
    "read /etc/hosts",
  );
  const mcp = stepText(
    tool("c", {
      tool: "mcp__github__search",
      target: '{"q":"x"}',
      mcp: { connectionId: "c1", connection: "github", tool: "search" },
    }),
  );
  assert.equal(mcp.label, 'github · search {"q":"x"}');
  assert.equal(mcp.full, '{\n  "q": "x"\n}');
});
