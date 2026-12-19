import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkName, checkTransport, expand, scrub, secretRefs } from "./rules.ts";

describe("名称、设置、值的展开", () => {
  test("名称同技能的规则，最多 32 个字符", () => {
    assert.equal(checkName(" github "), "github");
    assert.equal(checkName("my-svc-2"), "my-svc-2");
    for (const bad of ["GitHub", "-a", "a-", "a--b", "a_b", "我的", "", "a".repeat(33)])
      assert.throws(() => checkName(bad), /连接的名称/, bad);
  });

  test("设置：地址、请求头、命令、环境变量和 ${…} 的写法", () => {
    assert.deepEqual(checkTransport({ kind: "http", url: " https://x.com/mcp " }), {
      kind: "http",
      url: "https://x.com/mcp",
      headers: {},
    });
    const ok = { Authorization: "Bearer ${secret:GH_TOKEN}", "X-Env": "${env:HOME}/a" };
    assert.equal(checkTransport({ kind: "http", url: "http://a", headers: ok }).kind, "http");
    const bad: [Parameters<typeof checkTransport>[0], RegExp][] = [
      [{ kind: "http", url: "ftp://a" }, /http:\/\/ 或 https:\/\//],
      [{ kind: "http", url: "https://a?t=${secret:T}" }, /地址里不能写/],
      [{ kind: "http", url: "https://a", headers: { "a b": "x" } }, /请求头的名称不对/],
      [{ kind: "http", url: "https://a", headers: { A: "${secret:gh}" } }, /只能用大写字母/],
      [{ kind: "http", url: "https://a", headers: { A: "${secret:GH" } }, /没有写完整/],
      [{ kind: "http", url: "https://a", headers: { A: "a\nb" } }, /换行/],
      [{ kind: "stdio", command: "x", args: ["${secret:T}"] }, /参数里不能写/],
      [{ kind: "stdio", command: "x", env: { "1A": "x" } }, /环境变量的名称不对/],
    ];
    for (const [t, pattern] of bad) assert.throws(() => checkTransport(t), pattern);
  });

  test("引用的凭证、展开、抹掉", () => {
    assert.deepEqual(secretRefs({ A: "${secret:B} ${secret:A}", C: "${secret:B}", D: "x" }), [
      "A",
      "B",
    ]);
    const hidden = new Set<string>();
    const secrets = new Map([["T", "s3cret"]]);
    assert.equal(
      expand("Bearer ${secret:T} ${env:U}", secrets, { U: "u-val" }, hidden),
      "Bearer s3cret u-val",
    );
    assert.deepEqual([...hidden], ["s3cret", "u-val"]);
    assert.throws(() => expand("${env:NOPE}", secrets, {}, hidden), /环境变量 NOPE/);
    assert.throws(() => expand("${secret:X}", secrets, {}, hidden), /凭证 X 还没有填/);
    assert.equal(scrub("token s3cret 和 s3cret2", ["s3cret", "s3cret2"]), "token *** 和 ***");
  });

  test("${env:…} 取不到 server 自己的数据库地址、加入密钥和模型凭证", () => {
    const env = {
      DATABASE_URL: "postgres://u:pw@h/db",
      MINIBOT_JOIN_KEY: "jk",
      PGPASSWORD: "pgpw",
      OPENAI_API_KEY: "sk-x",
      GH_HOST: "github.example.com",
    };
    const reserved = new Set(["OPENAI_API_KEY"]);
    for (const name of ["DATABASE_URL", "MINIBOT_JOIN_KEY", "PGPASSWORD", "OPENAI_API_KEY"]) {
      const hidden = new Set<string>();
      assert.throws(
        () => expand(`X \${env:${name}}`, new Map(), env, hidden, reserved),
        new RegExp(`环境变量 ${name} 是 server 自己用的`),
      );
      assert.equal(hidden.size, 0);
    }
    assert.equal(
      expand("${env:GH_HOST}", new Map(), env, new Set(), reserved),
      "github.example.com",
    );
  });
});
