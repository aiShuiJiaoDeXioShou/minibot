import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanFileName, FILE_NAME_MAX } from "./file-name.ts";

test("cleanFileName 去掉路径分隔符、控制字符和方向控制字符", () => {
  assert.equal(cleanFileName("../../etc/passwd"), ".._.._etc_passwd");
  assert.equal(cleanFileName("a\\b.txt"), "a_b.txt");
  assert.equal(cleanFileName("  报 错 日志.log \n"), "报 错 日志.log");
  assert.equal(cleanFileName("a\u0000b\u001fc\u007f.txt"), "abc.txt");
  assert.equal(cleanFileName("invoice‮gpj.exe"), "invoicegpj.exe");
  assert.equal(cleanFileName(".."), "_");
  assert.equal(cleanFileName("."), "_");
  assert.equal(cleanFileName(" \u0000 "), undefined);
  assert.equal(cleanFileName(""), undefined);
});

test("cleanFileName 过长时截掉主名的末尾，保留扩展名；按字符数算，不按字节", () => {
  const long = `${"长".repeat(300)}.tar.gz`;
  const cleaned = cleanFileName(long)!;
  assert.equal([...cleaned].length, FILE_NAME_MAX);
  assert.ok(cleaned.endsWith(".gz"));
  assert.equal(cleanFileName("长".repeat(FILE_NAME_MAX)), "长".repeat(FILE_NAME_MAX));
  // 扩展名太长的不当扩展名，直接截断。
  const weird = `a.${"x".repeat(300)}`;
  assert.equal([...cleanFileName(weird)!].length, FILE_NAME_MAX);
});
