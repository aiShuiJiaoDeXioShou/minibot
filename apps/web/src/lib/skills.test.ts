import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bot, Part, Skill } from "@minibot/protocol/api";
import { frontmatterFields, groupSkills, ownerText, sizeText, skillEventText } from "./skills.ts";

type ToolPart = Extract<Part, { kind: "tool" }>;
const tool = (over: Partial<ToolPart>): ToolPart => ({
  kind: "tool",
  id: "t",
  tool: "skill",
  target: "install pg-slow-query",
  state: "ok",
  ...over,
});

test("事件行：安装、覆盖、改归属、删除；list、use、失败不算", () => {
  const team = { kind: "team" } as const;
  const db = { kind: "bot", botId: "db" } as const;
  const skill = (
    action: "install" | "update" | "move" | "remove",
    owner: typeof team | typeof db,
  ) => tool({ skill: { action, name: "pg-slow-query", owner } });
  assert.equal(skillEventText(skill("install", team)), "已安装技能「pg-slow-query」（团队共享）");
  assert.equal(
    skillEventText(skill("update", db), "db-01"),
    "已更新技能「pg-slow-query」（db-01 自己的）",
  );
  assert.equal(skillEventText(skill("install", db)), "已安装技能「pg-slow-query」（它自己的）");
  assert.equal(skillEventText(skill("move", team)), "已把技能「pg-slow-query」改成团队共享");
  assert.equal(
    skillEventText(skill("move", db), "db-01"),
    "已把技能「pg-slow-query」改成 db-01 自己的",
  );
  assert.equal(skillEventText(skill("remove", team)), "已删除技能「pg-slow-query」");
  assert.equal(skillEventText(tool({ target: "use pg-slow-query" })), undefined);
  assert.equal(
    skillEventText(tool({ state: "error", skill: { action: "install", name: "x", owner: team } })),
    undefined,
  );
  assert.equal(skillEventText(tool({ tool: "routine" })), undefined);
});

test("归属和大小的说法", () => {
  assert.equal(ownerText({ kind: "team" }), "团队共享");
  assert.equal(ownerText({ kind: "bot", botId: "x" }, "db-01"), "db-01 自己的");
  assert.equal(ownerText({ kind: "bot", botId: "x" }, "主机"), "主机自己的");
  assert.equal(sizeText(512), "512 B");
  assert.equal(sizeText(18 * 1024 + 100), "18 KB");
  assert.equal(sizeText(2.4 * 1024 * 1024), "2.4 MB");
});

const s = (id: string, owner: Skill["owner"]): Skill => ({
  id,
  name: id,
  description: "",
  owner,
  files: [],
  size: 0,
  updatedAt: 0,
});
test("分组：团队共享的一组，Bot 自己的按 Bot 分组并配上名称", () => {
  const bots = [{ id: "db", name: "db-01" }] as Bot[];
  const groups = groupSkills(
    [
      s("a", { kind: "team" }),
      s("b", { kind: "bot", botId: "db" }),
      s("c", { kind: "bot", botId: "gone" }),
      s("d", { kind: "bot", botId: "db" }),
    ],
    bots,
  );
  assert.deepEqual(
    groups.team.map((x) => x.id),
    ["a"],
  );
  assert.deepEqual(
    groups.bots.map((g) => [g.botId, g.bot?.name, g.skills.map((x) => x.id)]),
    [
      ["db", "db-01", ["b", "d"]],
      ["gone", undefined, ["c"]],
    ],
  );
});

test("frontmatter 的字段：去掉 name 和 description，映射和多行的保留换行，单行的去掉引号", () => {
  const yaml = [
    "name: pg-slow-query",
    "description: >",
    "  查慢查询。",
    "license: 'Apache-2.0'",
    "metadata:",
    "  author: ops",
    '  version: "1.0"',
    "allowed-tools: Bash(psql:*) Read",
    "# 注释",
  ].join("\n");
  assert.deepEqual(frontmatterFields(yaml), [
    { key: "license", value: "Apache-2.0" },
    { key: "metadata", value: 'author: ops\nversion: "1.0"' },
    { key: "allowed-tools", value: "Bash(psql:*) Read" },
  ]);
  assert.deepEqual(frontmatterFields("name: a\ndescription: b"), []);
});
