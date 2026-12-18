import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSystemPrompt } from "./prompt.ts";

const input = {
  machine: "backup-01",
  bot: { id: "b1", name: "备份助手", prompt: "## 我管的\n备份" },
  memory: "## 团队约定\n- 改配置前先备份",
  botMemory: "## 偏好\n- 用中文",
  ledger: "# 机器台账\n## 系统\n- macOS",
  bots: [{ id: "b1", name: "备份助手" }],
  sections: ["## 交付文件（deliver）\n- 用 deliver"],
};

test("职责说明、两份记忆和台账的原文各自放在标签里，里面的标题不和提示词自己的章节混在一起", () => {
  const prompt = buildSystemPrompt(input);
  for (const [tag, text] of [
    ["role", input.bot.prompt],
    ["team-memory", input.memory],
    ["memory", input.botMemory],
    ["ledger", input.ledger],
  ])
    assert.ok(prompt.includes(`<${tag}>\n${text}\n</${tag}>`), tag);
  // 原文里的 `## 团队约定` 只出现在标签里，标签外的二级标题只有提示词自己的。
  const outside = prompt.replace(/^<(role|team-memory|memory|ledger)>$[\s\S]*?^<\/\1>$/gm, "");
  assert.deepEqual(outside.match(/^## .*/gm), [
    "## 工作约定",
    "## 交付文件（deliver）",
    "## 职责说明",
    "## 团队记忆",
    "## 你的记忆",
    "## 机器台账（" + outside.match(/## 机器台账（(.*)）/)?.[1] + "）",
  ]);
});

test("开头列出全部工具的名字", () => {
  const first = buildSystemPrompt(input).split("\n").slice(0, 2).join("\n");
  for (const tool of [
    "bash",
    "read",
    "write",
    "edit",
    "routine",
    "deliver",
    "skill",
    "mcp",
    "team_memory",
  ])
    assert.ok(first.includes(tool), tool);
});
