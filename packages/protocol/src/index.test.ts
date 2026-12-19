import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isThinking,
  MCP_TOOL_NAME_MAX,
  mcpToolName,
  PROTOCOL_VERSION,
  REJECT_REASON,
  parseRunnerMessage,
  parseServerMessage,
} from "./index.ts";

const hello = {
  type: "hello",
  protocol: PROTOCOL_VERSION,
  credential: "c",
  machineId: "m1",
  name: "file-server",
  os: "linux",
  arch: "x64",
  version: "0.0.0",
  host: false,
  running: ["j1"],
  ledger: "",
};

test("parseRunnerMessage 接受字段齐全的 hello、event、done", () => {
  assert.deepEqual(parseRunnerMessage(JSON.stringify(hello)), hello);
  const event = { type: "event", jobId: "j1", seq: 1, event: { kind: "delta", text: "你好" } };
  assert.deepEqual(parseRunnerMessage(JSON.stringify(event)), event);
  const tool = { ...event, event: { kind: "tool_start", id: "t", name: "bash", args: { a: 1 } } };
  assert.deepEqual(parseRunnerMessage(JSON.stringify(tool)), tool);
  const done = { type: "done", jobId: "j1", seq: 2, status: "succeeded", ledger: "# 台账" };
  assert.deepEqual(parseRunnerMessage(JSON.stringify(done)), done);
});

test("hello 里加入密钥和机器凭证恰好带一个", () => {
  const { credential: _, ...bare } = hello;
  const joining = { ...bare, joinKey: "k" };
  assert.deepEqual(parseRunnerMessage(JSON.stringify(joining)), joining);
  assert.equal(parseRunnerMessage(JSON.stringify(bare)), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, joinKey: "k" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, credential: "" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, machineId: "" })), undefined);
  // 机器 id、名称这些短字段不能为空，也不能超过 200 个字符。
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, name: "" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, name: "x".repeat(201) })), undefined);
  assert.equal(
    parseRunnerMessage(JSON.stringify({ ...hello, machineId: "m".repeat(201) })),
    undefined,
  );
});

test("拒绝的原因放得进 WebSocket 的关闭帧（最多 123 个字节）", () => {
  for (const reason of Object.values(REJECT_REASON))
    assert.ok(Buffer.byteLength(reason) <= 123, reason);
});

test("welcome 可以带新机器的凭证", () => {
  const welcome = { type: "welcome", acked: {}, credential: "c" };
  assert.deepEqual(parseServerMessage(JSON.stringify(welcome)), welcome);
  assert.equal(parseServerMessage(JSON.stringify({ ...welcome, credential: 1 })), undefined);
});

test("parseRunnerMessage 拒绝缺字段、类型不对和不认识的消息", () => {
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, name: 1 })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...hello, running: [1] })), undefined);
  const event = { type: "event", jobId: "j1", seq: -1, event: { kind: "delta", text: "" } };
  assert.equal(parseRunnerMessage(JSON.stringify(event)), undefined);
  const badKind = { ...event, seq: 1, event: { kind: "toString", text: "" } };
  assert.equal(parseRunnerMessage(JSON.stringify(badKind)), undefined);
  const done = { type: "done", jobId: "j1", seq: 2, status: "running" };
  assert.equal(parseRunnerMessage(JSON.stringify(done)), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ type: "constructor" })), undefined);
  assert.equal(parseRunnerMessage("null"), undefined);
  assert.equal(parseRunnerMessage("不是 JSON"), undefined);
});

test("parseServerMessage 校验 job 的嵌套字段", () => {
  const job = {
    type: "job",
    jobId: "j1",
    sessionId: "t1",
    token: "x",
    bot: { id: "b1", name: "主机", prompt: "" },
    model: { provider: "deepseek", id: "deepseek-chat", contextWindow: 64000, api: "x" },
    teamMemory: "",
    botMemory: "# 记忆",
    skills: [{ name: "log-check", description: "查日志", owner: "team" }],
    mcpTools: [
      {
        name: "mcp__github__search",
        connectionId: "c1",
        description: "搜索",
        parameters: { type: "object" },
        connection: "github",
        tool: "search",
      },
    ],
    attachments: [{ id: "f1", messageId: "m1", name: "a.log", size: 3, mime: "text/plain" }],
    prompt: "看看磁盘",
  };
  assert.deepEqual(parseServerMessage(JSON.stringify(job)), job);
  assert.equal(parseServerMessage(JSON.stringify({ ...job, bot: { id: "b1" } })), undefined);
  for (const bad of [
    { ...job, botMemory: undefined },
    { ...job, skills: [{ name: "x", description: "y", owner: "me" }] },
    { ...job, mcpTools: [{ ...job.mcpTools[0], parameters: "{}" }] },
    { ...job, attachments: [{ ...job.attachments[0], size: -1 }] },
    { ...job, attachments: undefined },
    { ...job, model: { ...job.model, input: "image" } },
    { ...job, thinking: "xhigh" },
    { ...job, thinking: true },
  ])
    assert.equal(parseServerMessage(JSON.stringify(bad)), undefined);
  const thinking = { ...job, thinking: "high" };
  assert.deepEqual(parseServerMessage(JSON.stringify(thinking)), thinking);
  assert.deepEqual(parseServerMessage('{"type":"welcome","acked":{"j1":3}}'), {
    type: "welcome",
    acked: { j1: 3 },
  });
  assert.equal(parseServerMessage('{"type":"welcome","acked":{"j1":"3"}}'), undefined);
});

const call = (args: unknown, tool = "routine") =>
  JSON.stringify({ type: "call", jobId: "j1", callId: "c1", tool, args });

test("parseRunnerMessage 接受 routine 的四种动作", () => {
  const cron = { cron: "0 9 * * 1-5", timezone: "Asia/Shanghai" };
  for (const args of [
    { action: "create", name: "巡检", instruction: "查磁盘", schedule: cron, webhook: false },
    { action: "create", name: "告警", instruction: "排查", webhook: true },
    {
      action: "create",
      name: "提醒",
      instruction: "提醒续费",
      schedule: { at: "2027-01-05T09:00:00" },
      webhook: true,
    },
    { action: "list" },
    { action: "update", id: "r1", instruction: "查磁盘和内存" },
    { action: "update", id: "r1", schedule: null, webhook: true },
    { action: "update", id: "r1", schedule: cron },
    { action: "delete", id: "r1" },
  ])
    assert.deepEqual(parseRunnerMessage(call(args)), {
      type: "call",
      jobId: "j1",
      callId: "c1",
      tool: "routine",
      args,
    });
});

test("parseRunnerMessage 拒绝字段不对的 call", () => {
  const create = { action: "create", name: "巡检", instruction: "查磁盘", webhook: true };
  for (const args of [
    undefined,
    "list",
    {},
    { action: "run" },
    { action: "toString" },
    { ...create, name: " " },
    { ...create, instruction: 1 },
    { ...create, webhook: "true" },
    // 没有任何触发方式
    { ...create, webhook: false },
    { action: "create", name: "巡检", instruction: "查磁盘" },
    // 定时触发：cron 和 at 只能有一个，都不能为空
    { ...create, schedule: {} },
    { ...create, schedule: null },
    { ...create, schedule: "0 9 * * *" },
    { ...create, schedule: { cron: "" } },
    { ...create, schedule: { cron: "0 9 * * *", at: "2027-01-05T09:00:00" } },
    { ...create, schedule: { cron: "0 9 * * *", timezone: 8 } },
    { ...create, schedule: { at: 1767574800 } },
    { action: "update" },
    { action: "update", id: "" },
    { action: "update", id: "r1", name: "" },
    { action: "update", id: "r1", schedule: { timezone: "Asia/Shanghai" } },
    { action: "update", id: "r1", webhook: 0 },
    { action: "delete" },
    { action: "delete", id: 1 },
  ])
    assert.equal(parseRunnerMessage(call(args)), undefined, JSON.stringify(args));

  const ok = JSON.parse(call({ action: "list" }));
  assert.equal(parseRunnerMessage(JSON.stringify({ ...ok, tool: "bash" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...ok, tool: "toString" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...ok, callId: "" })), undefined);
  assert.equal(parseRunnerMessage(JSON.stringify({ ...ok, jobId: undefined })), undefined);
});

test("parseRunnerMessage 接受 skill、mcp、mcp_tool、team_memory 的调用", () => {
  const http = { kind: "http", url: "https://mcp.example.com", headers: { A: "${secret:T}" } };
  const cases: [string, unknown][] = [
    ["skill", { action: "install", uploadId: "u1" }],
    ["skill", { action: "install", uploadId: "u1", owner: "team" }],
    ["skill", { action: "list" }],
    ["skill", { action: "remove", name: "log-check", owner: "bot" }],
    ["skill", { action: "move", name: "log-check", to: "team" }],
    ["mcp", { action: "add", name: "github", transport: http }],
    [
      "mcp",
      { action: "add", name: "fs", transport: { kind: "stdio", command: "npx", args: ["x"] } },
    ],
    ["mcp", { action: "list" }],
    ["mcp", { action: "update", name: "github", rename: "gh" }],
    ["mcp", { action: "add", name: "gh", transport: http, secretHints: { T: "设置页" } }],
    ["mcp", { action: "disable", name: "github", owner: "team" }],
    ["mcp", { action: "request_secret", name: "github", secret: "TOKEN", hint: "设置页" }],
    ["mcp_tool", { name: "mcp__github__search", arguments: { q: "x" } }],
    ["team_memory", { action: "read" }],
    ["team_memory", { action: "append", text: "改配置前先备份" }],
    ["team_memory", { action: "replace", old: "旧", new: "" }],
  ];
  for (const [tool, args] of cases)
    assert.deepEqual(parseRunnerMessage(call(args, tool)), {
      type: "call",
      jobId: "j1",
      callId: "c1",
      tool,
      args,
    });
});

test("parseRunnerMessage 拒绝参数不对的 skill、mcp、mcp_tool、team_memory 调用", () => {
  const cases: [string, unknown][] = [
    ["skill", { action: "use", name: "x" }],
    ["skill", { action: "install" }],
    ["skill", { action: "install", uploadId: "u1", owner: "me" }],
    ["skill", { action: "move", name: "x" }],
    ["mcp", { action: "add", name: "x", transport: { kind: "ws", url: "x" } }],
    ["mcp", { action: "add", name: "x", transport: { kind: "http", url: "x", headers: { a: 1 } } }],
    ["mcp", { action: "add", name: "x", transport: { kind: "stdio", command: "x", args: "a b" } }],
    ["mcp", { action: "request_secret", name: "x" }],
    ["mcp", { action: "remove" }],
    ["mcp", { action: "add", name: "x", transport: { kind: "http", url: "x" }, secretHints: 1 }],
    ["mcp_tool", { name: "x" }],
    ["mcp_tool", { name: "x", arguments: [] }],
    ["team_memory", { action: "append", text: "" }],
    ["team_memory", { action: "replace", old: "a" }],
    ["team_memory", { action: "write", text: "x" }],
  ];
  for (const [tool, args] of cases)
    assert.equal(
      parseRunnerMessage(call(args, tool)),
      undefined,
      `${tool} ${JSON.stringify(args)}`,
    );
});

test("mcpToolName 只留允许的字符，太长时截短并带上哈希", () => {
  assert.equal(mcpToolName("github", "search_code", "x"), "mcp__github__search_code");
  assert.equal(mcpToolName("我的 库", "a.b", "x"), "mcp________a_b");
  const long = mcpToolName("c".repeat(40), "t".repeat(40), "0123456789abcdef");
  assert.equal(long.length, MCP_TOOL_NAME_MAX);
  assert.ok(long.endsWith("_01234567"));
  assert.match(long, /^[A-Za-z0-9_-]+$/);
});

test("parseServerMessage 校验 result：成功带 content，失败带 error", () => {
  const ok = { type: "result", callId: "c1", ok: true, content: "已创建" };
  assert.deepEqual(parseServerMessage(JSON.stringify(ok)), ok);
  const image = { ...ok, images: [{ mime: "image/png", data: "iVBORw0" }] };
  assert.deepEqual(parseServerMessage(JSON.stringify(image)), image);
  const tool = { name: "mcp__gh__s", connectionId: "c", description: "", parameters: {} };
  const tools = { ...ok, mcpTools: [{ ...tool, connection: "gh", tool: "s" }] };
  assert.deepEqual(parseServerMessage(JSON.stringify(tools)), tools);
  const failed = { type: "result", callId: "c1", ok: false, error: "没有这条例行任务" };
  assert.deepEqual(parseServerMessage(JSON.stringify(failed)), failed);

  for (const bad of [
    { type: "result", callId: "c1", ok: true },
    { type: "result", callId: "c1", ok: true, error: "x" },
    { type: "result", callId: "c1", ok: false, content: "x" },
    { type: "result", callId: "c1", ok: "true", content: "x" },
    { type: "result", callId: "c1", content: "x" },
    { type: "result", callId: "", ok: true, content: "x" },
    { type: "result", ok: true, content: "x" },
    { type: "result", callId: "c1", ok: true, content: "x", images: [{ mime: "image/png" }] },
    { type: "result", callId: "c1", ok: true, content: "x", images: "x" },
    { type: "result", callId: "c1", ok: true, content: "x", mcpTools: [{ name: "x" }] },
  ])
    assert.equal(parseServerMessage(JSON.stringify(bad)), undefined, JSON.stringify(bad));
  // call 只能由 runner 发，result 只能由 server 发
  assert.equal(parseRunnerMessage(JSON.stringify(ok)), undefined);
  assert.equal(parseServerMessage(call({ action: "list" })), undefined);
});

test("isThinking 只认关、低、中、高四档", () => {
  for (const level of ["off", "low", "medium", "high"]) assert.equal(isThinking(level), true);
  for (const bad of ["minimal", "xhigh", "max", "High", "", undefined, null, 1])
    assert.equal(isThinking(bad), false);
});
