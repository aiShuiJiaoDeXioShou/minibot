import assert from "node:assert/strict";
import { test } from "node:test";
import { highlightShell, type ShellTokenKind } from "./shell-highlight.ts";

const kinds = (source: string) =>
  highlightShell(source)
    .filter((t) => t.kind !== "plain")
    .map((t): [ShellTokenKind, string] => [t.kind, t.text]);

test("片段拼起来和原文相同", () => {
  const samples = [
    `grep -n "db:generate" AGENTS.md apps/*/AGENTS.md 2>/dev/null; ps -eo pid,command | grep -v grep`,
    "ls -la ~/.minibot\necho '---'  # 分隔\nFOO=1 sudo env X=$HOME node a.js && cat <<EOF",
    `echo "a \\"b\\" $x" 'unterminated`,
    "",
  ];
  for (const s of samples)
    assert.equal(
      highlightShell(s)
        .map((t) => t.text)
        .join(""),
      s,
    );
});

test("分隔符后面的第一个词是命令名，其余是参数和选项", () => {
  assert.deepEqual(
    kinds(`grep -n "db:generate" AGENTS.md 2>/dev/null; ps -eo pid | grep -v grep`),
    [
      ["command", "grep"],
      ["flag", "-n"],
      ["string", `"db:generate"`],
      ["arg", "AGENTS.md"],
      ["operator", "2>"],
      ["arg", "/dev/null"],
      ["operator", ";"],
      ["command", "ps"],
      ["flag", "-eo"],
      ["arg", "pid"],
      ["operator", "|"],
      ["command", "grep"],
      ["flag", "-v"],
      ["arg", "grep"],
    ],
  );
});

test("sudo、环境变量赋值后面的词才是命令名；换行开始新的命令，续行不算", () => {
  assert.deepEqual(kinds("FOO=1 sudo ls\nwhich node \\\n  minibot"), [
    ["arg", "FOO=1"],
    ["command", "sudo"],
    ["command", "ls"],
    ["command", "which"],
    ["arg", "node"],
    ["arg", "\\\n"],
    ["arg", "minibot"],
  ]);
});

test("变量和注释单独标出", () => {
  assert.deepEqual(kinds("echo $HOME/${X} # 看看"), [
    ["command", "echo"],
    ["variable", "$HOME"],
    ["arg", "/"],
    ["variable", "${X}"],
    ["comment", "# 看看"],
  ]);
});
