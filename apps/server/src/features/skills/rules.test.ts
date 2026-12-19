import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SKILL_FILE_MAX_BYTES, SKILL_FILES_MAX } from "@minibot/protocol";
import { checkSkill, parseBundle, pathProblem, splitSkillMd, type UploadFile } from "./rules.ts";

const md = (frontmatter: string, body = "# 做法\n\n1. 先看磁盘\n") =>
  `---\n${frontmatter}\n---\n${body}`;
const file = (path: string, text: string, executable = false): UploadFile => ({
  path,
  executable,
  content: Buffer.from(text),
});

const problems = (files: UploadFile[]) => {
  const r = checkSkill({ files });
  assert.ok(!r.ok);
  return r.problems.join("\n");
};

describe("技能的规则", () => {
  test("路径：不能有 ..、不能是绝对路径、不能有空段和反斜杠", () => {
    assert.equal(pathProblem("SKILL.md"), undefined);
    assert.equal(pathProblem("scripts/check.sh"), undefined);
    assert.equal(pathProblem(".hidden/a"), undefined);
    assert.match(pathProblem("../x")!, /\.\./);
    assert.match(pathProblem("a/../../x")!, /\.\./);
    assert.match(pathProblem("/etc/passwd")!, /绝对路径/);
    assert.match(pathProblem("C:/x")!, /绝对路径/);
    assert.match(pathProblem("a\\b")!, /反斜杠/);
    assert.match(pathProblem("a//b")!, /空的一段/);
    assert.match(pathProblem("./a")!, /空的一段或 \./);
    assert.match(pathProblem("")!, /空/);
  });

  test("frontmatter：认 BOM 和 Windows 换行；没有时返回 undefined", () => {
    assert.deepEqual(splitSkillMd("\uFEFF---\r\nname: a\r\n---\r\n正文"), {
      frontmatter: "name: a",
      body: "正文",
    });
    assert.deepEqual(splitSkillMd("---\nname: a\n---"), { frontmatter: "name: a", body: "" });
    assert.equal(splitSkillMd("# 没有 frontmatter"), undefined);
    assert.equal(splitSkillMd("---\nname: a\n"), undefined);
  });

  test("合规的：多行、折叠、引号、映射都按 YAML 解析，约定以外的字段不管", () => {
    const result = checkSkill({
      folder: "pg-slow-query",
      files: [
        file(
          "SKILL.md",
          md(
            [
              "name: 'pg-slow-query'",
              "description: >",
              "  查 PostgreSQL 的慢查询。",
              "  数据库变慢时用。",
              "license: Apache-2.0",
              "compatibility: 需要 psql",
              "metadata:",
              '  author: "ops"',
              "  version: '1.0'",
              "allowed-tools: Bash(psql:*) Read",
              "x-custom:",
              "  - 随便什么",
            ].join("\n"),
          ),
        ),
        file("scripts/run.sh", "#!/bin/sh\n", true),
      ],
    });
    assert.equal(result.ok, true);
    assert.ok(result.ok);
    assert.equal(result.name, "pg-slow-query");
    assert.equal(result.description, "查 PostgreSQL 的慢查询。 数据库变慢时用。\n");
    assert.deepEqual(result.warnings, []);
  });

  test("不合规的：违反的每一条都列出来", () => {
    const result = checkSkill({
      folder: "disk-check",
      files: [
        file("SKILL.md", md("name: Disk--Check-")),
        file("../evil", "x"),
        file("a/b", "x"),
        file("a/b", "y"),
      ],
    });
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    const all = result.problems.join("\n");
    assert.match(all, /只能用小写字母/);
    assert.match(all, /不能以连字符开头或结尾/);
    assert.match(all, /连续的连字符/);
    assert.match(all, /要和所在的文件夹同名，文件夹现在叫「disk-check」/);
    assert.match(all, /缺少 description/);
    assert.match(all, /\.\./);
    assert.match(all, /「a\/b」重复/);
    assert.equal(result.problems.length, 7);
  });

  test("可选字段的类型、长度；name 和 description 的长度", () => {
    const result = checkSkill({
      files: [
        file(
          "SKILL.md",
          md(
            [
              `name: ${"a".repeat(65)}`,
              `description: ${"说".repeat(1025)}`,
              "license: [1]",
              `compatibility: ${"x".repeat(501)}`,
              "metadata: 文字",
              "allowed-tools: [a, b]",
            ].join("\n"),
          ),
        ),
      ],
    });
    assert.ok(!result.ok);
    assert.equal(result.problems.length, 6, result.problems.join("\n"));
  });

  test("没有 SKILL.md、小写的 skill.md、YAML 写错、不是映射", () => {
    assert.match(problems([file("README.md", "x")]), /没有 SKILL.md/);
    assert.match(problems([file("skill.md", md("name: a"))]), /全大写/);
    assert.match(problems([file("SKILL.md", "# 只有正文")]), /frontmatter 开头/);
    assert.match(problems([file("SKILL.md", md("name: [a"))]), /不是合法的 YAML/);
    assert.match(problems([file("SKILL.md", md("name: a\nname: b"))]), /不是合法的 YAML/);
    assert.match(problems([file("SKILL.md", md("- a\n- b"))]), /映射/);
  });

  test("只提醒不拒绝：Claude 的两条限制、metadata 的值不是字符串、SKILL.md 太长", () => {
    const result = checkSkill({
      folder: "claude-helper",
      files: [
        file(
          "SKILL.md",
          md(
            "name: claude-helper\ndescription: 用 <tag> 包起来\nmetadata:\n  version: 1.0",
            "行\n".repeat(600),
          ),
        ),
      ],
    });
    assert.ok(result.ok);
    assert.equal(result.warnings.length, 4, result.warnings.join("\n"));
    assert.match(result.warnings.join("\n"), /anthropic 或 claude/);
    assert.match(result.warnings.join("\n"), /< 或 >/);
    assert.match(result.warnings.join("\n"), /metadata/);
    assert.match(result.warnings.join("\n"), /references\//);
  });

  test("上传的请求体：格式、文件数、单个文件和合计大小", () => {
    // 不合格时抛 AppError：写法不对是 invalid（400），超过上限是 too-large（413）。
    assert.throws(() => parseBundle([]), {
      kind: "invalid",
      message: "请求体要是 SkillBundle 的 JSON",
    });
    assert.throws(() => parseBundle({ files: "x" }), {
      kind: "invalid",
      message: "files 要是数组",
    });
    assert.throws(() => parseBundle({ files: [{ path: "a" }] }), { kind: "invalid" });
    const many = Array.from({ length: SKILL_FILES_MAX + 1 }, (_, i) => ({
      path: `f${i}`,
      executable: false,
      data: "",
    }));
    assert.throws(() => parseBundle({ files: many }), { kind: "too-large" });
    const big = Buffer.alloc(SKILL_FILE_MAX_BYTES + 1).toString("base64");
    assert.throws(() => parseBundle({ files: [{ path: "big", executable: false, data: big }] }), {
      kind: "too-large",
      message: /单个文件最多 5\.0 MB/,
    });
    const half = Buffer.alloc(SKILL_FILE_MAX_BYTES - 1).toString("base64");
    assert.throws(
      () =>
        parseBundle({
          files: [1, 2].map((i) => ({ path: `f${i}`, executable: false, data: half })),
        }),
      { kind: "too-large", message: /合计超过 8\.0 MB/ },
    );
    const parsed = parseBundle({
      folder: "x",
      files: [{ path: "SKILL.md", executable: true, data: Buffer.from("hi").toString("base64") }],
    });
    assert.deepEqual(parsed, {
      folder: "x",
      files: [{ path: "SKILL.md", executable: true, content: Buffer.from("hi") }],
    });
  });
});
