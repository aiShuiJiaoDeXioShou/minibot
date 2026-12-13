/**
 * 设计稿的假数据：一个五台机器、六个 Bot 的小团队，内容取自 PRD 第 3 节的场景。
 * 时间都相对于打开页面的时刻生成，所以「今天」「昨天」总是对的。
 */
import type {
  Bot,
  Chat,
  Machine,
  Member,
  Message,
  Part,
  Provider,
  Routine,
  RunStatus,
} from "@/lib/model.ts";

/** 设计稿的全部数据，结构和将来 server 给的一样。 */
export type DesignState = {
  meId: string;
  members: Member[];
  machines: Machine[];
  bots: Bot[];
  chats: Chat[];
  messages: Message[];
  routines: Routine[];
  providers: Provider[];
  defaultModel: string | undefined;
  timezone: string;
  joinKey: string;
  serverUrl: string;
  memory: string;
  inviteLink: string | undefined;
};

const MIN = 60_000;
const HOUR = 60 * MIN;

/** 今天某个时刻（本地时区），用来生成「今天 09:00」这样的时间。 */
function today(hour: number, minute = 0, second = 0) {
  const d = new Date();
  d.setHours(hour, minute, second, 0);
  return d.getTime();
}

const text = (t: string): Part => ({ kind: "text", text: t });
const tool = (
  id: string,
  kind: "bash" | "read" | "write" | "edit" | "routine",
  target: string,
  output = "",
): Part => ({
  kind: "tool",
  id,
  tool: kind,
  target,
  state: "ok",
  output,
});

let seq = 0;
const mid = () => `m${++seq}`;

const bot = (id: string, name: string, machineId: string, prompt: string, model?: string): Bot => ({
  id,
  name,
  machineId,
  prompt,
  model,
  chatId: `c-${id}`,
});

function said(
  chatId: string,
  threadId: string,
  memberId: string,
  at: number,
  body: string,
): Message {
  return {
    id: mid(),
    chatId,
    threadId,
    author: { kind: "member", id: memberId },
    createdAt: at,
    parts: [text(body)],
  };
}

function replied(
  chatId: string,
  threadId: string,
  botId: string,
  at: number,
  seconds: number,
  parts: Part[],
  status: RunStatus = "succeeded",
): Message {
  const id = mid();
  return {
    id,
    chatId,
    threadId,
    author: { kind: "bot", id: botId },
    createdAt: at,
    parts,
    run: {
      id: `run-${id}`,
      status,
      startedAt: at,
      endedAt: status === "running" ? undefined : at + seconds * 1000,
    },
  };
}

const LEDGER_FS = `# file-server
- Ubuntu 24.04，8 核 / 16G，根分区 200G
- nginx 1.24，配置在 \`/etc/nginx/sites-enabled\`
- samba 4.19，共享目录 \`/srv/share\`
- 备份脚本 \`/opt/backup/run.sh\`，每晚 02:00

## 改动记录
- 12-14 清理 30 天前的 nginx 日志；新增 \`/etc/cron.weekly/clean-nginx-logs\``;

const MEMORY = `# 团队约定

- 工作时间 9:00–18:30。工作时间内重启对外服务前，先在 # 运维 里说一声。
- 改任何配置之前，先把原文件复制一份到同目录，文件名后加 \`.bak-日期\`。
- 巡检标准：磁盘超过 80%、内存超过 90%、备份超过 26 小时没成功，都算「需要关注」。

# 联系人

- 网络和 NAS：老赵
- 财务电脑：小李（只在工作日处理）
`;

/** 生成一份新的假数据。 */
export function seed(): DesignState {
  const now = Date.now();
  const yesterday = (hour: number, minute = 0) => today(hour, minute) - 24 * HOUR;

  const members: Member[] = [
    { id: "wang", name: "小王", email: "wang@example.com" },
    { id: "li", name: "小李", email: "li@example.com" },
    { id: "zhao", name: "老赵", email: "zhao@example.com" },
  ];
  const machines: Machine[] = [
    {
      id: "host",
      name: "主机",
      isHost: true,
      online: true,
      os: "Ubuntu 24.04",
      runnerVersion: "0.1.0",
      lastSeenAt: now,
      ledger: "# 主机\n- Ubuntu 24.04，4 核 / 8G\n- minibot server 和 PostgreSQL 16 在这台机器上",
      ledgerSyncedAt: yesterday(17, 40),
    },
    {
      id: "fs",
      name: "file-server",
      isHost: false,
      online: true,
      os: "Ubuntu 24.04",
      runnerVersion: "0.1.0",
      lastSeenAt: now,
      ledger: LEDGER_FS,
      ledgerSyncedAt: today(10, 6),
    },
    {
      id: "db",
      name: "db-01",
      isHost: false,
      online: true,
      os: "Debian 12",
      runnerVersion: "0.1.0",
      lastSeenAt: now,
      ledger:
        "# db-01\n- Debian 12，16 核 / 64G，数据盘 1T（`/data`）\n- PostgreSQL 16，数据目录 `/data/pg`",
      ledgerSyncedAt: today(9, 1),
    },
    {
      id: "web",
      name: "web-01",
      isHost: false,
      online: false,
      os: "Ubuntu 22.04",
      runnerVersion: "0.1.0",
      lastSeenAt: yesterday(23, 47),
      ledger: "# web-01\n- Ubuntu 22.04，4 核 / 8G\n- 官网和内部 wiki，nginx + node 22",
      ledgerSyncedAt: yesterday(18, 20),
    },
    {
      id: "nas",
      name: "nas-01",
      isHost: false,
      online: true,
      os: "Debian 12",
      runnerVersion: "0.1.0",
      lastSeenAt: now,
      ledger: "# nas-01\n- Debian 12，4 块 8T 硬盘，RAID 5\n- NFS 共享 `/export/backup`",
      ledgerSyncedAt: today(8, 0),
    },
    {
      id: "fin",
      name: "财务电脑",
      isHost: false,
      online: true,
      os: "Ubuntu 22.04",
      runnerVersion: "0.1.0",
      lastSeenAt: now,
      ledger: "# 财务电脑\n- Ubuntu 22.04，4 核 / 8G\n- 每天把账套备份到 NAS 的 `/mnt/nas/backup`",
      ledgerSyncedAt: today(9, 2),
    },
  ];
  const bots: Bot[] = [
    bot("bot-host-35", "主机", "host", ""),
    bot("bot-fs-26", "file-server", "fs", ""),
    bot(
      "bot-backup-23",
      "备份助手",
      "fs",
      "负责 /opt/backup 下的备份脚本和每晚的备份任务，出问题时排查并修复。",
      "deepseek/deepseek-v4-flash",
    ),
    bot("bot-db-4", "db-01", "db", ""),
    bot("bot-web-10", "web-01", "web", ""),
    bot("bot-fin-30", "财务电脑", "fin", "这台机器给财务用，白天尽量不要重启，有改动先问小李。"),
  ];
  const chats: Chat[] = [
    ...bots.map((b): Chat => ({ id: b.chatId, kind: "bot", botId: b.id })),
    { id: "g-patrol", kind: "group", name: "巡检" },
    { id: "g-ops", kind: "group", name: "运维" },
  ];

  const routines: Routine[] = [
    {
      id: "r-patrol",
      botId: "bot-fs-26",
      name: "每日巡检",
      instruction:
        "@file-server @db-01 @web-01 @财务电脑 检查磁盘、内存、关键服务、昨晚的备份是否成功。按团队记忆里的巡检标准，有需要关注的写在最前面。",
      schedule: {
        kind: "cron",
        cron: "0 9 * * 1-5",
        text: "工作日 09:00",
        timezone: "Asia/Shanghai",
      },
      chatId: "g-patrol",
      enabled: true,
      nextAt: today(9) + 24 * HOUR,
      lastAt: today(9),
      lastStatus: "succeeded",
      count: 12,
    },
    {
      id: "r-disk",
      botId: "bot-db-4",
      name: "磁盘告警",
      instruction: "收到监控系统的磁盘告警后，找出占用最大的目录，能安全清理的直接清理，并回报。",
      webhook: "http://192.168.1.10:3000/hook/9pLc2vRtXw7Bq4mZ",
      chatId: "c-bot-db-4",
      enabled: true,
      lastAt: today(3, 12),
      lastStatus: "succeeded",
      count: 3,
    },
    {
      id: "r-backup",
      botId: "bot-backup-23",
      name: "检查昨晚的备份",
      instruction:
        "看 /opt/backup/logs 里昨晚的备份日志，失败了就重跑一次，再失败就在 # 运维 里说。",
      schedule: { kind: "cron", cron: "30 7 * * *", text: "每天 07:30", timezone: "Asia/Shanghai" },
      chatId: "c-bot-backup-23",
      enabled: true,
      nextAt: today(7, 30) + 24 * HOUR,
      lastAt: today(7, 30),
      lastStatus: "succeeded",
      count: 26,
    },
    {
      id: "r-restart",
      botId: "bot-fs-26",
      name: "重启测试服务",
      instruction: "重启 staging 上的 app 服务，确认健康检查通过。",
      schedule: { kind: "once", at: today(18) + 5 * 24 * HOUR, timezone: "Asia/Shanghai" },
      chatId: "c-bot-fs-26",
      enabled: false,
      count: 0,
    },
  ];

  const routineSaid = (
    routineId: string,
    chatId: string,
    threadId: string,
    at: number,
    via: "schedule" | "webhook",
    body: string,
  ): Message => ({
    id: mid(),
    chatId,
    threadId,
    author: {
      kind: "routine",
      id: routineId,
      botId: routines.find((r) => r.id === routineId)!.botId,
      via,
    },
    createdAt: at,
    parts: [text(body)],
  });

  const patrol = routines[0]!.instruction;
  const messages: Message[] = [
    // 主机：装好就能用（PRD 场景 8）
    said("c-bot-host-35", "th-h1", "wang", yesterday(17, 38), "这台机器现在什么情况"),
    replied("c-bot-host-35", "th-h1", "bot-host-35", yesterday(17, 38) + 4000, 21, [
      tool(
        "h1",
        "bash",
        "uptime",
        " 17:38:12 up 12 days,  3:02,  1 user,  load average: 0.31, 0.28, 0.25",
      ),
      tool(
        "h2",
        "bash",
        "df -h / /var/lib/postgresql",
        "Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda2       100G   38G   57G  40% /",
      ),
      tool("h3", "bash", "systemctl is-active minibot postgresql", "active\nactive"),
      text(
        "一切正常，负载很低。\n\n| 项目 | 现在 |\n|---|---|\n| 负载 | 0.31 |\n| 根分区 | 40%（剩 57G） |\n| 内存 | 3.1G / 8G |\n| minibot、PostgreSQL | 运行中 |\n\n台账初稿已经写在 `~/.minibot/ledger.md`。",
      ),
    ]),

    // file-server：排障（PRD 场景 1）
    said("c-bot-fs-26", "th-f1", "wang", today(10, 2), "磁盘为什么满了"),
    replied("c-bot-fs-26", "th-f1", "bot-fs-26", today(10, 2, 5), 48, [
      tool(
        "f1",
        "bash",
        "df -h",
        "Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda2       200G  192G  8.0G  96% /",
      ),
      tool(
        "f2",
        "bash",
        "du -sh /var/* | sort -h | tail -5",
        "1.2G\t/var/cache\n2.8G\t/var/lib\n3.1G\t/var/backups\n5.4G\t/var/www\n41G\t/var/log",
      ),
      tool(
        "f3",
        "bash",
        "ls -lhS /var/log/nginx | head -3",
        "-rw-r----- 1 www-data adm  38G Dec 14 10:01 access.log\n-rw-r----- 1 www-data adm 1.9G Dec 14 10:01 error.log",
      ),
      text("根分区用了 96%。**/var/log/nginx 占 41G**，`access.log` 没有做轮转，单个文件 38G。"),
      text("建议清掉 30 天前的日志，并加上每周清理。要我现在做吗？"),
    ]),
    said("c-bot-fs-26", "th-f1", "wang", today(10, 5), "把 30 天前的日志清掉，再加个每周清理"),
    replied("c-bot-fs-26", "th-f1", "bot-fs-26", today(10, 5, 3), 64, [
      tool("f4", "bash", "find /var/log/nginx -name '*.log*' -mtime +30 -delete", ""),
      tool("f5", "bash", "truncate -s 0 /var/log/nginx/access.log && systemctl reload nginx", ""),
      tool(
        "f6",
        "write",
        "/etc/cron.weekly/clean-nginx-logs",
        "#!/bin/sh\nfind /var/log/nginx -name '*.log*' -mtime +30 -delete",
      ),
      tool(
        "f7",
        "edit",
        "~/.minibot/ledger.md",
        "+ - 12-14 清理 30 天前的 nginx 日志；新增 /etc/cron.weekly/clean-nginx-logs",
      ),
      text("已清理 36G，根分区降到 61%。"),
      text("每周清理加在 `/etc/cron.weekly/clean-nginx-logs`，每周一凌晨执行。改动已经记进台账。"),
    ]),

    // 备份助手：正在执行（设计稿打开后几秒内完成）
    said("c-bot-backup-23", "th-b1", "li", now - 20_000, "昨晚的备份怎么比平时慢了一个小时？"),
    replied(
      "c-bot-backup-23",
      "th-b1",
      "bot-backup-23",
      now - 18_000,
      0,
      [
        tool(
          "b1",
          "bash",
          "tail -n 20 /opt/backup/logs/2026-12-14.log",
          "02:00:01 start\n02:00:03 rsync /srv/share -> nas:/backup/share\n03:41:55 done, 182G transferred",
        ),
        text("看了昨晚的日志，rsync 这一步从 02:00 跑到 03:41，传了 182G，平时只传"),
      ],
      "running",
    ),

    // db-01：建 webhook（PRD 场景 7），以及一次 webhook 触发
    said(
      "c-bot-db-4",
      "th-d1",
      "wang",
      yesterday(16, 20),
      "给我一个链接，监控系统告警时调用它，你来排查",
    ),
    replied("c-bot-db-4", "th-d1", "bot-db-4", yesterday(16, 20) + 3000, 9, [
      tool("d1", "routine", "磁盘告警"),
      text(
        "建好了，把这个链接填到监控系统的告警通知里：\n\n```\nhttp://192.168.1.10:3000/hook/9pLc2vRtXw7Bq4mZ\n```\n\n收到告警后我会在这里开一个新线程排查并回复。链接之后也能在我的「例行任务」里复制。",
      ),
    ]),
    routineSaid(
      "r-disk",
      "c-bot-db-4",
      "th-d2",
      today(3, 12),
      "webhook",
      `${routines[1]!.instruction}\n\n告警内容：\n\n\`\`\`\n{"alert":"disk_usage","host":"db-01","mount":"/data","value":85,"threshold":80}\n\`\`\``,
    ),
    replied("c-bot-db-4", "th-d2", "bot-db-4", today(3, 12, 2), 37, [
      tool(
        "d2",
        "bash",
        "du -sh /data/* | sort -h | tail -3",
        "12G\t/data/tmp\n96G\t/data/pg_wal\n710G\t/data/pg",
      ),
      tool("d3", "bash", "find /data/tmp -mtime +7 -delete", ""),
      text("`/data` 用了 85%。主要是数据库本身（710G）在长，这个不能清。"),
      text(
        "`/data/tmp` 里 7 天前的导出文件清掉了 12G，现在 84%。按最近一周的增长，大约 20 天后写满，需要人决定扩容还是归档。",
      ),
    ]),

    // web-01：离线（PRD C-7）
    said("c-bot-web-10", "th-w1", "zhao", today(8, 40), "官网打不开了，看一下"),
    {
      id: mid(),
      chatId: "c-bot-web-10",
      threadId: "th-w1",
      author: { kind: "bot", id: "bot-web-10" },
      createdAt: today(8, 40) + 1000,
      parts: [{ kind: "notice", text: "机器离线，未执行。最后在线：昨天 23:47。" }],
    },

    // # 巡检：每日巡检触发后，被 @ 的 Bot 各自在线程里回报（PRD 场景 4）
    routineSaid("r-patrol", "g-patrol", "th-p0", yesterday(9), "schedule", patrol),
    replied("g-patrol", "th-p0", "bot-fs-26", yesterday(9) + 30_000, 41, [
      text("一切正常。磁盘 58%，内存 40%，nginx / smb 运行中，备份 02:10 完成。"),
    ]),
    replied("g-patrol", "th-p0", "bot-db-4", yesterday(9) + 35_000, 50, [
      text("一切正常。数据盘 81%，按标准算需要关注，其余正常。"),
    ]),
    replied("g-patrol", "th-p0", "bot-fin-30", yesterday(9) + 38_000, 33, [text("一切正常。")]),

    routineSaid("r-patrol", "g-patrol", "th-p1", today(9), "schedule", patrol),
    replied("g-patrol", "th-p1", "bot-fs-26", today(9, 0, 30), 38, [
      text("一切正常。磁盘 61%，内存 42%，nginx / smb 运行中，备份 02:10 完成。"),
    ]),
    replied("g-patrol", "th-p1", "bot-db-4", today(9, 0, 35), 52, [
      text("**需要关注**：数据盘 82%，按最近一周的增长约 20 天后写满。其余正常。"),
    ]),
    replied(
      "g-patrol",
      "th-p1",
      "bot-fin-30",
      today(9, 0, 40),
      64,
      [
        {
          kind: "tool",
          id: "p1",
          tool: "bash",
          target: "ls /mnt/nas/backup",
          state: "error",
          output: "ls: cannot open directory '/mnt/nas/backup': Permission denied",
        },
        text("没查完：读取备份目录时没有权限（`/mnt/nas/backup`）。磁盘 47%，内存 63%，其余正常。"),
      ],
      "failed",
    ),
    {
      id: mid(),
      chatId: "g-patrol",
      threadId: "th-p1",
      author: { kind: "bot", id: "bot-web-10" },
      createdAt: today(9, 0, 1),
      parts: [{ kind: "notice", text: "机器离线，未执行。最后在线：昨天 23:47。" }],
    },
    said("g-patrol", "th-p1", "li", today(9, 12), "@老赵 财务电脑那个 NAS 权限你知道是怎么回事吗"),
    said("g-patrol", "th-p1", "wang", today(9, 15), "@db-01 看看是哪张表涨得最快"),
    replied("g-patrol", "th-p1", "bot-db-4", today(9, 15, 3), 29, [
      tool(
        "p2",
        "bash",
        'psql -c "select relname, pg_size_pretty(pg_total_relation_size(relid)) from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 3"',
        " relname      | size\n--------------+-------\n access_log   | 402 GB\n orders       | 96 GB\n order_items  | 71 GB",
      ),
      text(
        "涨得最快的是 `access_log`：\n\n| 表 | 大小 | 一周增长 |\n|---|---|---|\n| access_log | 402 GB | +31 GB |\n| orders | 96 GB | +2 GB |\n| order_items | 71 GB | +1 GB |\n\n`access_log` 存的是网站访问记录，三个月前的数据没有被查询过。可以考虑按月分区，把旧分区导出到 NAS 后删掉。",
      ),
    ]),

    // # 运维：跨机器排查（PRD 场景 5）
    said(
      "g-ops",
      "th-o1",
      "zhao",
      yesterday(15, 30),
      "@web-01 看看 db-01 上面报的连接数告警是不是你这边引起的",
    ),
    replied("g-ops", "th-o1", "bot-web-10", yesterday(15, 30) + 4000, 72, [
      tool("o1", "bash", "ss -tn state established '( dport = :5432 )' | wc -l", "187"),
      tool("o2", "bash", "pm2 list", "│ wiki   │ online │ 14 │\n│ site   │ online │  3 │"),
      text(
        "是我这边。wiki 进程一小时内重启了 14 次，每次都新开连接池但旧连接没关，现在连着 db-01 的有 187 个。",
      ),
      text(
        "已经把 wiki 的连接池上限从 100 改成 20，并修了重启时不关连接的配置。改动在 `/srv/wiki/.env`，原文件备份为 `.env.bak-1213`。",
      ),
    ]),
  ];

  const providers: Provider[] = [
    {
      id: "deepseek",
      name: "DeepSeek",
      connected: true,
      auth: ["apiKey"],
      models: ["deepseek/deepseek-v4-pro", "deepseek/deepseek-v4-flash"],
    },
    {
      id: "anthropic",
      name: "Anthropic",
      connected: false,
      auth: ["oauth", "apiKey"],
      models: ["anthropic/claude-sonnet-4-5", "anthropic/claude-haiku-4-5"],
    },
    {
      id: "openai",
      name: "OpenAI",
      connected: false,
      auth: ["oauth", "apiKey"],
      models: ["openai/gpt-5", "openai/gpt-5-mini"],
    },
    {
      id: "github-copilot",
      name: "GitHub Copilot",
      connected: false,
      auth: ["oauth"],
      models: ["github-copilot/gpt-5-mini", "github-copilot/claude-sonnet-4-5"],
    },
    {
      id: "google",
      name: "Google Gemini",
      connected: false,
      auth: ["apiKey"],
      models: ["google/gemini-2.5-pro", "google/gemini-2.5-flash"],
    },
    {
      id: "openrouter",
      name: "OpenRouter",
      connected: false,
      auth: ["apiKey"],
      models: ["openrouter/auto"],
    },
  ];

  return {
    meId: "wang",
    members,
    machines,
    bots,
    chats,
    messages: messages.toSorted((a, b) => a.createdAt - b.createdAt),
    routines,
    providers,
    defaultModel: "deepseek/deepseek-v4-pro",
    timezone: "Asia/Shanghai",
    joinKey: "7Q2M-K9XD-4TLP-83WA",
    serverUrl: "http://192.168.1.10:3000",
    memory: MEMORY,
    inviteLink: undefined,
  };
}
