import { describe, it } from "node:test";
import { RuleTester } from "oxlint/plugins-dev";
import { chineseComments, exportJsdoc, moduleComment, noRawSvg } from "./index.ts";

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester();

tester.run("chinese-comments", chineseComments, {
  valid: [
    "// 重连前等一秒\nfoo();",
    "// `ws.close()` 之后不会再触发 message\nfoo();",
    "// oxlint-disable-next-line no-console -- 启动日志\nfoo();",
    "/** @type {import('x').Y} */\nconst a = 1;",
    "// https://example.com/a/b\nfoo();",
    "// ---\nfoo();",
  ],
  invalid: [
    { code: "// wait before reconnecting\nfoo();", errors: 1 },
    { code: "/** Parses the hello message. */\nfoo();", errors: 1 },
  ],
});

tester.run("module-comment", moduleComment, {
  valid: ["/** 入口。 */\nimport 'a';", "#!/usr/bin/env node\n// 入口\nfoo();", ""],
  invalid: [
    { code: "import 'a';\n// 入口\nfoo();", errors: 1 },
    { code: "#!/usr/bin/env node\nfoo();", errors: 1 },
  ],
});

tester.run("export-jsdoc", exportJsdoc, {
  valid: [
    "/** 协议版本。 */\nexport const a = 1;",
    "const a = 1;\nexport { a };",
    "export * from 'a';",
    "/** 入口。 */\nexport default function main() {}",
  ],
  invalid: [
    { code: "export const a = 1;", errors: 1 },
    { code: "// 协议版本\nexport function a() {}", errors: 1 },
    { code: "export default {};", errors: 1 },
  ],
});

tester.run("no-raw-svg", noRawSvg, {
  valid: [{ code: "const a = <Icon name='check' />;", filename: "a.tsx" }],
  invalid: [{ code: "const a = <svg viewBox='0 0 16 16' />;", filename: "a.tsx", errors: 1 }],
});
