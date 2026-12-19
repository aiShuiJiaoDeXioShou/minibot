import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SKILL_FILE_MAX_BYTES,
  SKILL_FILES_MAX,
  type SkillArgs,
  type SkillBundle,
} from "@minibot/protocol";
import type {
  Bot,
  MessagePage,
  Part,
  ServerEvent,
  Skill,
  SkillDetail,
  SkillFileContent,
} from "@minibot/protocol/api";
import { checkSkill, jobSkills, parseBundle, pathProblem, splitSkillMd } from "./skills.ts";
import type { UploadFile } from "./skills.ts";
import { joinRunner, FakeSocket } from "#testing/runner.ts";
import { skipWithoutDatabase, useTestDatabase } from "#testing/database.ts";
import { testClient } from "#testing/client.ts";
import { testDeps, type TestDeps } from "#testing/app.ts";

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
    assert.deepEqual(parseBundle({ files: "x" }), { error: "files 要是数组", status: 400 });
    assert.equal((parseBundle({ files: [{ path: "a" }] }) as { status: number }).status, 400);
    const many = Array.from({ length: SKILL_FILES_MAX + 1 }, (_, i) => ({
      path: `f${i}`,
      executable: false,
      data: "",
    }));
    assert.equal((parseBundle({ files: many }) as { status: number }).status, 413);
    const big = Buffer.alloc(SKILL_FILE_MAX_BYTES + 1).toString("base64");
    const one = parseBundle({ files: [{ path: "big", executable: false, data: big }] });
    assert.match((one as { error: string }).error, /单个文件最多 5\.0 MB/);
    const half = Buffer.alloc(SKILL_FILE_MAX_BYTES - 1).toString("base64");
    const two = parseBundle({
      files: [1, 2].map((i) => ({ path: `f${i}`, executable: false, data: half })),
    });
    assert.match((two as { error: string }).error, /合计超过 8\.0 MB/);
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

const boss = { name: "老板", email: "boss@example.com", password: "correct horse" };

type Result = { type: "result"; callId: string; ok: boolean; content?: string; error?: string };

async function until(check: () => boolean | Promise<boolean>, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("等待超时");
    await new Promise((r) => setTimeout(r, 10));
  }
}

const bundle = (
  folder: string,
  frontmatter: string,
  extra: SkillBundle["files"] = [],
): SkillBundle => ({
  folder,
  files: [
    { path: "SKILL.md", executable: false, data: Buffer.from(md(frontmatter)).toString("base64") },
    ...extra,
  ],
});
const b64 = (text: string) => Buffer.from(text).toString("base64");
const ok = (r: Result) => {
  assert.equal(r.ok, true, r.error);
  return r.content!;
};
const skillMdOf = (b: SkillBundle) =>
  Buffer.from(b.files.find((f) => f.path === "SKILL.md")!.data, "base64").toString();

// 按顺序进行，共用一套依赖：机器 m1 上有「主机」和「db-01」两个 Bot，各自有一次执行中的任务。
describe("skill 工具和接口", { skip: skipWithoutDatabase }, () => {
  const t = useTestDatabase();
  let deps: TestDeps;
  let app: TestDeps["http"];
  let web: ReturnType<typeof testClient>;
  let host: FakeSocket;
  let hostBot: Bot;
  let db01: Bot;
  // 两个 Bot 各一次执行中的任务：任务 id 和令牌。
  let hostJob: { jobId: string; token: string };
  let dbJob: { jobId: string; token: string };
  const events: ServerEvent[] = [];
  let callSeq = 0;
  let seq = 0;

  async function call(jobId: string, args: SkillArgs): Promise<Result> {
    const callId = `c${++callSeq}`;
    host.receive({ type: "call", jobId, callId, tool: "skill", args });
    const found = () => host.sent.find((m) => m.type === "result" && m.callId === callId) as Result;
    await until(() => found() !== undefined);
    return found();
  }
  const upload = async (token: string, body: unknown) => {
    const res = await app.request("/api/runner/skill-uploads", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return {
      status: res.status,
      body: (await res.json()) as { uploadId?: string; error?: string },
    };
  };
  const install = async (
    job: { jobId: string; token: string },
    b: SkillBundle,
    owner?: "team" | "bot",
  ) => {
    const up = await upload(job.token, b);
    assert.equal(up.status, 200, up.body.error);
    return call(job.jobId, {
      action: "install",
      uploadId: up.body.uploadId!,
      ...(owner && { owner }),
    });
  };

  const fetchSkill = async (token: string, name: string, owner?: string) => {
    const res = await app.request(`/api/runner/skills/${name}${owner ? `?owner=${owner}` : ""}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    return { status: res.status, body: (await res.json()) as SkillBundle & { error?: string } };
  };
  const startJob = async (bot: Bot, text: string) => {
    await web.post(`/api/chats/${bot.chatId}/messages`, { text });
    const job = host.sent.filter((m) => m.type === "job").at(-1);
    return { jobId: job.jobId as string, token: job.token as string, skills: job.skills };
  };

  test("准备：一台机器、两个 Bot，各有一次执行中的任务", async () => {
    deps = await testDeps(t.db);
    const browser = new FakeSocket();
    deps.events.attach(browser.asWebSocket(), { sessionId: "s", member: { ...boss, id: "u" } });
    browser.send = (text) => void events.push(JSON.parse(text));
    app = deps.http;
    web = testClient(app);
    host = await joinRunner(deps.hub);
    await deps.persist.settled();
    await web.post("/api/setup", boss);
    await web.patch("/api/settings", { defaultModel: "faux/m" });
    [hostBot] = (await web.get<Bot[]>("/api/bots")).body as [Bot];
    db01 = (await web.post<Bot>("/api/bots", { machineId: "m1", name: "db-01", prompt: "" })).body;
    hostJob = await startJob(hostBot, "装技能");
    dbJob = await startJob(db01, "用技能");
  });

  test("上传要任务令牌；超过上限 413", async () => {
    assert.equal((await upload("nope", bundle("a", "name: a"))).status, 401);
    const many = Array.from({ length: SKILL_FILES_MAX + 1 }, (_, i) => ({
      path: `f${i}`,
      executable: false,
      data: "",
    }));
    const res = await upload(hostJob.token, { files: many });
    assert.equal(res.status, 413);
    assert.match(res.body.error!, /最多 200 个/);
  });

  test("install：装成 Bot 自己的，结果写明文件数；网页收到 changed；工具调用上填了 skill 字段", async () => {
    events.length = 0;
    // 先报工具开始，再走 call，再报工具结束：和 runner 的顺序一样。
    host.receive({
      type: "event",
      jobId: hostJob.jobId,
      seq: ++seq,
      event: {
        kind: "tool_start",
        id: "t1",
        name: "skill",
        args: { action: "install", path: "/tmp/x/disk-check/" },
      },
    });
    const content = ok(
      await install(
        hostJob,
        bundle("disk-check", "name: disk-check\ndescription: 查磁盘占用", [
          { path: "scripts/top.sh", executable: true, data: b64("#!/bin/sh\ndu -a | sort -n\n") },
          {
            path: "assets/logo.bin",
            executable: false,
            data: Buffer.from([0, 1, 2]).toString("base64"),
          },
        ]),
      ),
    );
    assert.match(content, /已安装技能 disk-check（你自己的），3 个文件/);
    assert.deepEqual(
      events.filter((e) => e.type === "changed"),
      [{ type: "changed", resource: "skills" }],
    );
    host.receive({
      type: "event",
      jobId: hostJob.jobId,
      seq: ++seq,
      event: { kind: "tool_end", id: "t1", ok: true, output: content },
    });
    const part = deps.hub.job(hostJob.jobId)!.parts.find((p) => p.kind === "tool") as Extract<
      Part,
      { kind: "tool" }
    >;
    assert.equal(part.target, "install disk-check");
    assert.deepEqual(part.skill, {
      action: "install",
      name: "disk-check",
      owner: { kind: "bot", botId: hostBot.id },
    });
  });

  test("不合规时逐条写明违反了什么，没有装上", async () => {
    const result = await install(hostJob, bundle("my-skill", "name: My-Skill"));
    assert.equal(result.ok, false);
    assert.match(result.error!, /没有安装/);
    assert.match(result.error!, /1\. name「My-Skill」只能用小写字母/);
    assert.match(result.error!, /2\. name「My-Skill」要和所在的文件夹同名/);
    assert.match(result.error!, /3\. frontmatter 缺少 description/);
    assert.equal((await web.get<Skill[]>("/api/skills")).body.length, 1);
  });

  test("上传 id 只在上传它的那次任务里有效，用过一次就没了", async () => {
    const up = await upload(hostJob.token, bundle("x", "name: x\ndescription: d"));
    const other = await call(dbJob.jobId, { action: "install", uploadId: up.body.uploadId! });
    assert.match(other.error!, /找不到这次上传/);
    ok(await call(hostJob.jobId, { action: "install", uploadId: up.body.uploadId! }));
    const again = await call(hostJob.jobId, { action: "install", uploadId: up.body.uploadId! });
    assert.match(again.error!, /找不到这次上传/);
    ok(await call(hostJob.jobId, { action: "remove", name: "x" }));
  });

  test("同名同归属的再装一次是覆盖（update），文件整批替换", async () => {
    const content = ok(
      await install(
        hostJob,
        bundle("disk-check", "name: disk-check\ndescription: 查磁盘占用，新版"),
      ),
    );
    assert.match(content, /已覆盖技能 disk-check/);
    const [skill] = (await web.get<Skill[]>("/api/skills")).body;
    assert.equal(skill!.description, "查磁盘占用，新版");
    assert.deepEqual(
      skill!.files.map((f) => f.path),
      ["SKILL.md"],
    );
    assert.equal(skill!.updatedBy, hostBot.id);
  });

  test("Bot 自己的技能别的 Bot 看不到、取不到、删不了", async () => {
    assert.equal((await fetchSkill(dbJob.token, "disk-check")).status, 404);
    assert.deepEqual(await jobSkills(t.db, db01.id), []);
    const r = await call(dbJob.jobId, { action: "remove", name: "disk-check" });
    assert.match(r.error!, /没有叫 disk-check 的技能/);
    assert.match(ok(await call(dbJob.jobId, { action: "list" })), /还没有你能用的技能/);
  });

  test("团队共享的所有 Bot 都能用；同名时 Bot 自己的优先", async () => {
    const content = ok(
      await install(hostJob, bundle("disk-check", "name: disk-check\ndescription: 团队版"), "team"),
    );
    assert.match(content, /你自己也有一条叫 disk-check 的技能/);
    assert.deepEqual(await jobSkills(t.db, db01.id), [
      { name: "disk-check", description: "团队版", owner: "team" },
    ]);
    assert.deepEqual(await jobSkills(t.db, hostBot.id), [
      { name: "disk-check", description: "查磁盘占用，新版", owner: "bot" },
    ]);
    assert.match(skillMdOf((await fetchSkill(hostJob.token, "disk-check")).body), /新版/);
    assert.match(skillMdOf((await fetchSkill(hostJob.token, "disk-check", "team")).body), /团队版/);
    assert.match(skillMdOf((await fetchSkill(dbJob.token, "disk-check")).body), /团队版/);
    const list = ok(await call(hostJob.jobId, { action: "list" }));
    assert.match(list, /- disk-check（你自己的/);
    assert.match(list, /团队共享的 disk-check 和你自己的同名/);
    // 下发任务时 job.skills 也是这样：新建一个 Bot，它的第一次任务就带着团队共享的。
    const web01 = (
      await web.post<Bot>("/api/bots", { machineId: "m1", name: "web-01", prompt: "" })
    ).body;
    const next = await startJob(web01, "看看有什么技能");
    assert.deepEqual(next.skills, [{ name: "disk-check", description: "团队版", owner: "team" }]);
  });

  test("取用：给出全部文件和可执行位；owner 写错 400", async () => {
    ok(
      await install(
        dbJob,
        bundle("log-tail", "name: log-tail\ndescription: 看日志", [
          { path: "scripts/tail.sh", executable: true, data: b64("tail -n 100 $1\n") },
        ]),
      ),
    );
    const { status, body } = await fetchSkill(dbJob.token, "log-tail");
    assert.equal(status, 200);
    assert.deepEqual(
      body.files.map((f) => [f.path, f.executable]),
      [
        ["SKILL.md", false],
        ["scripts/tail.sh", true],
      ],
    );
    assert.equal((await fetchSkill(dbJob.token, "log-tail", "nobody")).status, 400);
  });

  test("move：改归属；目标归属里有同名的时失败；改成一样的失败", async () => {
    const clash = await call(hostJob.jobId, { action: "move", name: "disk-check", to: "team" });
    assert.match(clash.error!, /团队共享的技能里已经有一条叫 disk-check 的/);
    const same = await call(dbJob.jobId, {
      action: "move",
      name: "log-tail",
      owner: "bot",
      to: "bot",
    });
    assert.match(same.error!, /已经是你自己的/);
    host.receive({
      type: "event",
      jobId: dbJob.jobId,
      seq: 1,
      event: {
        kind: "tool_start",
        id: "m1",
        name: "skill",
        args: { action: "move", name: "log-tail", to: "team" },
      },
    });
    const content = ok(await call(dbJob.jobId, { action: "move", name: "log-tail", to: "team" }));
    assert.match(content, /从你自己的改成团队共享的/);
    host.receive({
      type: "event",
      jobId: dbJob.jobId,
      seq: 2,
      event: { kind: "tool_end", id: "m1", ok: true, output: content },
    });
    const part = deps.hub.job(dbJob.jobId)!.parts.find((p) => p.kind === "tool") as Extract<
      Part,
      { kind: "tool" }
    >;
    assert.deepEqual(part.skill, { action: "move", name: "log-tail", owner: { kind: "team" } });
    assert.equal((await fetchSkill(hostJob.token, "log-tail")).status, 200);
  });

  test("网页接口：列表先团队共享的再按 Bot；详情带 frontmatter 和正文；文件内容；没有时 404", async () => {
    const list = (await web.get<Skill[]>("/api/skills")).body;
    assert.deepEqual(
      list.map((s) => [s.name, s.owner.kind]),
      [
        ["disk-check", "team"],
        ["log-tail", "team"],
        ["disk-check", "bot"],
      ],
    );
    const team = list[1]!;
    assert.deepEqual(team.files, [
      { path: "SKILL.md", size: team.files[0]!.size, text: true },
      { path: "scripts/tail.sh", size: 15, text: true },
    ]);
    const detail = (await web.get<SkillDetail>(`/api/skills/${team.id}`)).body;
    assert.equal(detail.frontmatter, "name: log-tail\ndescription: 看日志");
    assert.match(detail.body, /# 做法/);
    const content = (
      await web.get<SkillFileContent>(
        `/api/skills/${team.id}/file?path=${encodeURIComponent("scripts/tail.sh")}`,
      )
    ).body;
    assert.deepEqual(content, { path: "scripts/tail.sh", size: 15, text: "tail -n 100 $1\n" });
    assert.equal((await web.get(`/api/skills/${team.id}/file?path=nope`)).status, 404);
    assert.equal((await web.get("/api/skills/nope")).status, 404);
  });

  test("二进制文件在列表里不是文本，看内容时只有大小", async () => {
    await install(
      hostJob,
      bundle("bin-skill", "name: bin-skill\ndescription: 有二进制", [
        {
          path: "assets/a.bin",
          executable: false,
          data: Buffer.from([0xff, 0, 1]).toString("base64"),
        },
      ]),
    );
    const skill = (await web.get<Skill[]>("/api/skills")).body.find((s) => s.name === "bin-skill")!;
    assert.equal(skill.files.find((f) => f.path === "assets/a.bin")!.text, false);
    const content = (
      await web.get<SkillFileContent>(`/api/skills/${skill.id}/file?path=assets/a.bin`)
    ).body;
    assert.deepEqual(content, { path: "assets/a.bin", size: 3 });
  });

  test("remove：不写归属时先删自己的；网页接口不登录 401", async () => {
    host.receive({
      type: "event",
      jobId: hostJob.jobId,
      seq: ++seq,
      event: {
        kind: "tool_start",
        id: "r1",
        name: "skill",
        args: { action: "remove", name: "disk-check" },
      },
    });
    const content = ok(await call(hostJob.jobId, { action: "remove", name: "disk-check" }));
    assert.match(content, /已删除技能 disk-check（你自己的）/);
    host.receive({
      type: "event",
      jobId: hostJob.jobId,
      seq: ++seq,
      event: { kind: "tool_end", id: "r1", ok: true, output: content },
    });
    const part = deps.hub
      .job(hostJob.jobId)!
      .parts.find((p) => p.kind === "tool" && p.id === "r1") as Extract<Part, { kind: "tool" }>;
    assert.deepEqual(part.skill, {
      action: "remove",
      name: "disk-check",
      owner: { kind: "bot", botId: hostBot.id },
    });
    assert.deepEqual(
      (await jobSkills(t.db, hostBot.id)).map((s) => [s.name, s.owner]),
      [
        ["bin-skill", "bot"],
        ["disk-check", "team"],
        ["log-tail", "team"],
      ],
    );
    assert.equal((await testClient(app).get("/api/skills")).status, 401);
  });

  test("任务结束后令牌失效，取用 401；工具调用的 skill 字段随回复落库", async () => {
    host.receive({ type: "done", jobId: hostJob.jobId, seq: ++seq, status: "succeeded" });
    await deps.runs.settled();
    assert.equal((await fetchSkill(hostJob.token, "log-tail")).status, 401);
    const page = (await web.get<MessagePage>(`/api/chats/${hostBot.chatId}/messages`)).body;
    const tools = page.messages.flatMap((m) => m.parts).filter((p) => p.kind === "tool");
    assert.deepEqual(
      tools.map((p) => p.skill?.action),
      ["install", "remove"],
    );
  });

  test("删除 Bot 时它自己的技能一起删，团队共享的留着", async () => {
    events.length = 0;
    await web.delete(`/api/bots/${hostBot.id}`);
    assert.ok(events.some((e) => e.type === "changed" && e.resource === "skills"));
    const left = (await web.get<Skill[]>("/api/skills")).body;
    assert.deepEqual(
      left.map((s) => s.name),
      ["disk-check", "log-tail"],
    );
    assert.equal(
      left.every((s) => s.owner.kind === "team"),
      true,
    );
    // 装它的 Bot 被删了，`updatedBy` 没有了。
    assert.equal(left.find((s) => s.name === "disk-check")!.updatedBy, undefined);
  });
});
