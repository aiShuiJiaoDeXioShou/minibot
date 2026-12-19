/**
 * 网页 ↔ server 的接口约定：资源类型、每个 HTTP 接口的请求和响应、`/ws` 上的推送事件。
 * 0.2 的七条功能（D1 ～ D7，见 PRD 6.1 节的分工表）用到的类型、接口和事件也都在这里，各自的段落标了是哪一条。
 * server 和 web 都用 `@minibot/protocol/api` 引用，不各写一份。这个文件只有类型，没有运行时代码；
 * 请求体的校验在 server 的入口处做（`apps/server/src/api/`）。
 *
 * 全部接口通用的约定：
 * - 路径和方法集中写在本文件末尾的 `Api` 里，一个键一个接口，两边都以它为准。
 * - 请求体和响应体都是 JSON。时间一律是毫秒时间戳。可选字段没有值时不出现在 JSON 里，不写 `null`；
 *   只有修改类的请求体用 `null` 表示「清空」（如把 Bot 的模型改回默认）。
 * - 出错时状态码不是 2xx，响应体是 `ApiError`，`error` 是一句可以直接显示给用户的中文。常用的状态码：
 *   400 请求体不对；401 没登录；404 没有这个资源；409 和现有数据冲突（重名、机器离线等）；410 邀请或重置链接已失效。
 * - 登录态是 HttpOnly 的 cookie，网页不用自己带；除 `Api` 里注明「不用登录」的接口外，没登录一律 401。
 * - 列表接口返回全量，不分页；只有对话里的消息分页。
 */
import type { JobStatus, Thinking } from "./index.ts";

/**
 * 几处上限的取值。这个文件只有类型，取值写在 `@minibot/protocol` 的常量里（`FILE_MAX_BYTES` 等），网页和 server 都从那里取：
 * 单个文件（成果、附件）最大 20 MB，一条消息最多 10 个附件，消息的文字最多 20000 个字符。
 */

/** 出错时的响应体。 */
export type ApiError = { error: string };

/** 不需要返回内容的操作成功时的响应体。 */
export type Ok = { ok: true };

// ---- 资源 ----

/** 团队成员。 */
export type Member = { id: string; name: string; email: string };

/**
 * 一次任务的状态。`lost` 是「失联」：机器断线期间，执行中的任务显示成它，重连后以机器上报的为准。
 * `lost` 只出现在接口里，数据库里存的仍然是 `running`。
 */
export type RunStatus = "running" | JobStatus | "lost";

/** 一次任务。`endedAt` 在任务结束后才有。 */
export type Run = {
  id: string;
  status: RunStatus;
  startedAt: number;
  endedAt?: number | undefined;
};

/**
 * 装了 runner 的一台机器。`online` 以 server 上有没有它的连接为准；`lastSeenAt` 在连上和断开时更新。
 * `ledger` 是 server 上的台账副本（Markdown），机器离线时也能看，`ledgerSyncedAt` 是它最近一次同步的时间。
 */
export type Machine = {
  id: string;
  name: string;
  online: boolean;
  /** server 自己那台机器，不能移除（PRD D-8）。 */
  isHost: boolean;
  os: string;
  arch: string;
  runnerVersion: string;
  lastSeenAt: number;
  ledger: string;
  ledgerSyncedAt?: number;
  /** 这台机器上正在执行的任务数。 */
  running: number;
  /** 这台机器上最近开始的一次任务，`at` 是它开始的时间；还没有过任务时没有这个字段。 */
  lastRun?: { status: RunStatus; at: number } | undefined;
};

/** Bot 头像：身体形状和颜色（`bot-1` 到 `bot-6` 中的第几个），网页按它画（DESIGN.md「头像」）。 */
export type BotAvatarLook = {
  shape: "round" | "squircle" | "pill" | "cloud" | "gear" | "pebble";
  color: 1 | 2 | 3 | 4 | 5 | 6;
};

/**
 * 团队里的一个 Bot（D1：Bot 先是团队的成员，机器是它的工作环境）。`model` 是 `provider/id`，没有时用团队的默认模型。
 * `machineId` 是它现在在哪台机器上干活，没有这个字段就是「没有机器」：新建时选了「先不安排」，或者它所在的机器被移除了。
 * `memory` 是 Bot 记忆全文（Markdown），主本在 server 上：任务下发时带给 runner，任务结束时有变化就报回来存下（PRD 6.4）。
 * 网页只读；`memoryUpdatedAt` 是最近一次被 Bot 改动的时间，从没改过时没有。
 * `thinking` 是思考强度，新建的 Bot 是 `off`。它实际用的模型不支持思考时，值照旧保留，只是任务里不带。
 */
export type Bot = {
  id: string;
  name: string;
  /** 新建时选的头像。没有时（选这个功能之前建的 Bot）网页按 id 算一个，同一个 id 总是同一个头像。 */
  avatar?: BotAvatarLook;
  machineId?: string | undefined;
  prompt: string;
  model?: string | undefined;
  thinking: Thinking;
  /** 这个 Bot 自己的对话。 */
  chatId: string;
  memory: string;
  memoryUpdatedAt?: number;
  /** 它在任何一个对话里有正在执行的任务（含例行任务）。 */
  running: boolean;
};

/**
 * 一条对话里当前成员读到哪里（D3）。每个成员各有一份，接口按发请求的成员给。
 * - `readAt`：读到的那条消息的时间；从没读过时没有。
 * - `unread`：这条对话里有没有排在 `readAt` 之后、不是自己发的消息（别人发的、Bot 的回复、例行任务的指令都算；
 *   server 替 Bot 说的提示也算）。从没读过的对话，有任何不是自己发的消息就算未读。
 */
export type ReadState = { readAt?: number; unread: boolean };

/**
 * 对话：某个 Bot 自己的对话，或成员建的群聊。`lastMessageAt` 是最后一条消息的时间，还没有消息时没有。
 * 未读状态（D3）是发请求的成员自己的。
 */
export type Chat =
  | ({ id: string; kind: "bot"; botId: string; lastMessageAt?: number | undefined } & ReadState)
  | ({ id: string; kind: "group"; name: string; lastMessageAt?: number | undefined } & ReadState);

/**
 * Bot 的内置工具（PRD N-5、R-1，0.2 的 D2、D4、D5、D6）。`bash`、`read`、`write`、`edit` 在 runner 上执行；
 * 其余的由 server 执行（runner 发 `call`），`deliver` 的文件经 HTTP 上传。
 */
export type BuiltinTool =
  | "bash"
  | "read"
  | "write"
  | "edit"
  | "routine"
  | "deliver"
  | "skill"
  | "mcp"
  | "team_memory";

/**
 * 工具调用里的工具名：内置工具，或者某条连接（MCP）提供的工具。后者的名字是 server 按 `mcpToolName` 的规则生成的
 * （`mcp__<连接名>__<工具名>`，见 `@minibot/protocol` 的 `MCP_TOOL_PREFIX`），界面上不解析这个名字，
 * 看工具调用里的 `mcp` 字段才知道是哪条连接的哪个工具。
 */
export type ToolName = BuiltinTool | `mcp__${string}`;

/** 成果和附件的预览方式：`text` 按纯文本显示，`markdown` 渲染成 Markdown，`image` 显示成图片，`html` 在隔离的 iframe 里渲染，`pdf` 打开浏览器默认的 PDF 查看方式；不能预览的没有这个字段。 */
export type FilePreview = "text" | "markdown" | "image" | "html" | "pdf";

/**
 * server 上存着的一个文件（D2 的成果、D7 的附件共用）。`mime` 是存的时候定下的内容类型；`preview` 由 server 按 `mime` 和
 * 文件名定（1 MB 以内的文本类、HTML 和 Markdown 是 `text` / `html` / `markdown`，PDF 是 `pdf`，图片是 `image`），网页照它决定怎么打开。
 * 下载和预览的地址由网页按 `RawApi` 里 `GET /api/files/:id` 拼。
 */
export type FileRef = {
  id: string;
  name: string;
  size: number;
  mime: string;
  preview?: FilePreview;
};

/**
 * 一份成果（D2）：Bot 用 `deliver` 交付给团队的文件。`messageId` 是它所在的那条回复（所在的群聊被删、那条消息不在了时没有），
 * `chatId` 同理；`note` 是 Bot 写的一句说明。删除 Bot 时它的成果一起删；成员也可以单独删除。
 */
export type Deliverable = {
  id: string;
  botId: string;
  file: FileRef;
  note?: string;
  chatId?: string;
  messageId?: string;
  createdAt: number;
};

/**
 * `GET /api/deliverables` 的查询参数（D2，看板的「成果」先显示最近 50 条，往下接着取）：`before` 是上一页最后一份成果的 id，
 * 只取比它早的；`limit` 是最多几份（1～200）。都不写时返回全部。
 */
export type DeliverablesQuery = { before?: string; limit?: number };

/** `GET /api/files/usage` 的响应（PRD F-1）：server 上存着的全部文件（成果、附件、还没发出去的附件）一共几个、多少字节。 */
export type FileUsage = { count: number; bytes: number };

/**
 * 凭证卡片（D5）的状态。`waiting` 是等成员填；`filled` 是已经有人填了（这一张填的，或者同一条连接的同名凭证在别的卡片里填过）；
 * `void` 是不再需要：连接被删掉了，或者它已经不再引用这条凭证。
 */
export type SecretCardState = "waiting" | "filled" | "void";

/** 消息里的一段。Bot 的一条回复由文字和工具调用交替组成；成员的消息只有一段文字。 */
export type Part =
  | { kind: "text"; text: string }
  | {
      kind: "tool";
      /** 这次工具调用的 id，同一条消息里不重复。 */
      id: string;
      tool: ToolName;
      /**
       * 显示在工具名后面的那段：bash 是命令；read、write、edit、deliver 是文件路径；routine 是例行任务的名称；
       * skill、mcp 是动作和技能或连接的名称（如 `install log-check`）；team_memory 是动作；
       * MCP 工具是参数的 JSON（最多 2000 个字符，可能截断），是哪条连接的哪个工具看 `mcp`。
       */
      target: string;
      /**
       * 只有连接（MCP）提供的工具才有：哪条连接（id 和调用时的名称）的哪个工具（MCP 服务给的原名）。
       * 由 server 在工具调用开始时按这次任务下发的工具清单填上；连接之后被删了也还留着当时的名称。
       */
      mcp?: { connectionId: string; connection: string; tool: string };
      /** `running` 是还没有结果；任务被停止时，还在 `running` 的工具调用改成 `error`。 */
      state: "running" | "ok" | "error";
      output?: string;
      /** 输出超过 4 KB 被截断了（PRD C-3）。 */
      truncated?: boolean;
      /**
       * 只有 `routine` 工具成功创建、修改、删除了一条例行任务时才有，由 server 在工具调用结束时填上：
       * 做了什么，和这条例行任务操作之后的名称（删除的是删除前的名称）。查看列表、失败、还在执行的没有；
       * 加这个字段之前存下的消息也没有，这时只能看 `target`。
       */
      routine?: { action: "create" | "update" | "delete"; name: string };
      /**
       * 只有 `skill` 工具成功改动了一条技能时才有（D4），由 server 在工具调用结束时填上，界面据此把这一行显示成事件行：
       * `install` 是新装，`update` 是覆盖了同名同归属的，`move` 是改了归属，`remove` 是删除。`owner` 是操作之后的归属（删除的是删除前的），
       * `name` 是技能的名称。`list`、`use`、失败、还在执行的没有。
       */
      skill?: { action: "install" | "update" | "move" | "remove"; name: string; owner: Owner };
      /**
       * 只有 `mcp` 工具成功改动了一条连接时才有（D5），由 server 在工具调用结束时填上，界面据此把这一行显示成事件行。
       * `owner` 是操作之后的归属（删除的是删除前的），`name` 是操作之后的名称。`list`、`reconnect`、`request_secret`、失败、还在执行的没有。
       */
      connection?: {
        action: "add" | "update" | "enable" | "disable" | "remove";
        name: string;
        owner: Owner;
      };
    }
  /** 不是 Bot 说的话，是 server 替它说的，例如机器离线时（PRD C-7、R-6）。 */
  | { kind: "notice"; text: string }
  /**
   * D2：Bot 这次交付的一份成果，显示成卡片。由 server 在收到 runner 上传的文件时加在回复的末尾（那时 `deliver` 工具调用还在执行，
   * 一般就紧跟在它后面），
   * runner 不发对应的事件。`file` 和 `note` 是交付时的样子；成果被删除后 server 把 `removed` 改成 `true` 并发 `part` 事件，
   * 卡片显示「已删除」，不能再下载。`toolCallId` 是交付它的那次 `deliver` 工具调用的 id：界面在这次调用成功后只显示卡片，
   * 不再显示那一行工具调用。
   */
  | {
      kind: "deliverable";
      deliverableId: string;
      toolCallId: string;
      file: FileRef;
      note?: string;
      removed?: true;
    }
  /**
   * D5：凭证卡片。由 server 在处理 `mcp` 工具的 `add`、`update`、`request_secret` 时加进回复（新引用了还没填的 `${secret:NAME}` 时，每条一张），
   * runner 不发对应的事件。`name` 是凭证的名称（如 `GITHUB_TOKEN`），`hint` 是 Bot 写的一句去哪里拿。
   * 状态变化时 server 改这一段并发 `part` 事件；`filledBy` 是填的成员，`filledAt` 是填的时间，只在 `filled` 时有。
   * 填凭证用 `PUT /api/connections/:id/secrets/:name`，值不进这一段、不进对话记录。
   */
  | {
      kind: "secret";
      connectionId: string;
      connection: string;
      name: string;
      hint?: string;
      state: SecretCardState;
      filledBy?: string;
      filledAt?: number;
    }
  /**
   * D5：成员填了凭证之后，对话里以这个 Bot 的名义出现的那一行（「张三填写了 GITHUB_TOKEN，连接 github 已连上，提供 12 个工具」）。
   * 它是 server 替 Bot 发的一条新消息里唯一的一段，发在卡片所在的对话里；Bot 下次被唤醒时作为背景读到它。
   * `memberId` 是填的成员；`result` 是 server 随即去连的结果：连上了带工具数，连不上带原因（一句中文）。
   */
  | {
      kind: "secret-filled";
      memberId: string;
      connectionId: string;
      connection: string;
      name: string;
      result: { ok: true; tools: number } | { ok: false; error: string };
    }
  /**
   * D1：成员给 Bot 换了机器或者取消了它的机器之后，这个 Bot 自己的对话里出现的那一行（「小王把它换到了 backup-01」「小王取消了它的机器」）。
   * 它是 server 替 Bot 发的一条新消息里唯一的一段，不唤醒 Bot；Bot 下次被唤醒时作为背景读到它，知道自己换了地方。
   * `memberId` 是操作的成员；`machine` 是换到的机器当时的名称，没有这个字段就是取消了机器。新建 Bot 时选机器不发这一行。
   */
  | { kind: "machine-changed"; memberId: string; machine?: string };

/**
 * 消息的作者。例行任务触发时发出的那条指令，作者是例行任务：`id` 是例行任务的 id，`botId` 是它所属的 Bot，
 * `name` 是触发时的名称（例行任务之后可能被删，一次性的触发完就删）。
 * 成员或 Bot 被删除后，它们的消息还在，`id` 在成员列表或 Bot 列表里查不到。
 */
export type Author =
  | { kind: "member"; id: string }
  | { kind: "bot"; id: string }
  | {
      kind: "routine";
      id: string;
      botId: string;
      name: string;
      via: "schedule" | "webhook" | "manual";
    };

/**
 * 对话里的一条消息。对话是一条按时间排列的消息流，没有线程（PRD C-1）。
 * Bot 的回复在任务开始时就建好（`parts` 为空、`run.status` 是 `running`），执行中由 `/ws` 的事件往里追加；
 * 这时从接口取到的 `parts` 是到当时为止的内容。
 */
export type Message = {
  id: string;
  chatId: string;
  /** 例行任务的触发标记：同一次触发发出的指令和各个 Bot 的回复带同一个值（PRD R-5）。成员触发的没有。 */
  fireId?: string | undefined;
  author: Author;
  createdAt: number;
  parts: Part[];
  /** D7：成员发消息时附上的文件，按附上的顺序；没有附件时没有这个字段。Bot 的回复没有附件（它交付的文件是 `deliverable` 段）。 */
  attachments?: FileRef[];
  /** Bot 的回复才有：这条回复对应的那次任务。机器离线时的回复没有任务，只有一段 `notice`。 */
  run?: Run | undefined;
};

/**
 * 例行任务（PRD 4.6）。`schedule` 和 `webhook` 至少有一个。只能由 Bot 创建和修改，网页只能查看、启用停用、删除、立即触发。
 */
export type Routine = {
  id: string;
  botId: string;
  name: string;
  instruction: string;
  /** `timezone` 总是有值：创建时没写的，这里是团队默认时区。`text` 是 cron 的中文说法，如「工作日 09:00」。 */
  schedule?:
    | { kind: "cron"; cron: string; text: string; timezone: string }
    | { kind: "once"; at: number; timezone: string };
  /** 完整的 webhook 地址：`<server 地址>/hook/<随机串>`。 */
  webhook?: string;
  /** 触发时把指令发到哪个对话。 */
  chatId: string;
  enabled: boolean;
  /** 下次定时触发的时间；停用、或只有 webhook 时没有。 */
  nextAt?: number;
  lastAt?: number;
  /** 上一次触发的结果：被唤醒的 Bot 都做完之前是 `running`，有一个失败（含机器离线）就是 `failed`。 */
  lastStatus?: RunStatus;
  /** 累计触发次数。 */
  count: number;
};

/** 接入一个 provider 的方式：填 API key，或用账号登录。 */
export type AuthMethod = "apiKey" | "oauth";

/** pi 支持的一个模型 provider，以及 server 上有没有它的凭证。 */
export type Provider = {
  id: string;
  name: string;
  connected: boolean;
  /** 能用哪几种方式接入。 */
  auth: AuthMethod[];
  /** 接入后可选的模型，`provider/id` 的形式。 */
  models: string[];
  /** `models` 里支持思考的那些（pi 模型目录里 `reasoning` 为真），同样是 `provider/id`。 */
  thinkingModels: string[];
};

/**
 * 网页里接入模型时的一步（PRD M-5、M-6）。server 把 pi 登录过程中的提问和通知转成这几种，经 `/ws` 发给网页；
 * 网页按顺序显示，一次只显示最新的一步。`choose`、`prompt`、`select` 和 `pasteBack` 为真的 `open-url` 要用户回答
 * （`LoginAnswer`），其余的只是显示。`done` 和 `error` 是最后一步，之后这次接入不再有事件；出错后重试要重新发起。
 */
export type LoginStep =
  /** 选接入方式，回答 `options` 里的某个 `id`。发起时没指定方式、而这个 provider 有多种时才有这一步。 */
  | { kind: "choose"; options: { id: AuthMethod; label: string; hint: string }[] }
  /** 填一段文字，`secret` 为真时是密钥（输入框不显示明文）。API key 就是这样的一步。 */
  | { kind: "prompt"; message: string; secret: boolean; placeholder?: string }
  /** 从几项里选一项，回答选中的那一项的原文。 */
  | { kind: "select"; message: string; options: string[] }
  /** 打开授权链接；`pasteBack` 为真时，授权后浏览器跳到的 localhost 地址要粘贴回来作为回答。 */
  | { kind: "open-url"; message: string; url: string; pasteBack: boolean }
  | { kind: "device-code"; url: string; code: string }
  | { kind: "waiting"; message: string }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

/**
 * 全团队的设置。`defaultModel` 是 `provider/id`，还没选时没有；`timezone` 是 IANA 时区名，例行任务没写时区时用它。
 * `joinKey` 和 `serverUrl` 只读，用来拼加机器的命令（PRD D-5）：`serverUrl` 是机器连 server 用的地址，不带结尾的 `/`。
 */
export type Settings = {
  defaultModel?: string;
  timezone: string;
  joinKey: string;
  serverUrl: string;
  /**
   * 加入密钥来自环境变量 `MINIBOT_JOIN_KEY`（盖过了数据库里的那一把）时为 `true`，这时网页上不能更换；不是时没有这个字段。
   */
  joinKeyFromEnv?: true;
};

// ---- 技能、连接（D4、D5）：网页上只读 ----

/**
 * 技能和连接的归属：团队共享的（所有 Bot 都能用），或者某个 Bot 自己的（只有它能用）。同名时 Bot 自己的优先。
 * 这不是权限，只是谁用得到（原则 3）。
 */
export type Owner = { kind: "team" } | { kind: "bot"; botId: string };

/** 技能里的一个文件。`path` 是相对技能文件夹的路径，用 `/` 分隔（如 `scripts/check.sh`）；`text` 为真时可以在网页上看内容。 */
export type SkillFile = { path: string; size: number; text: boolean };

/**
 * 一条技能（D4，Agent Skills 约定，规则见 PRD 6.2 节）：一个文件夹，里面必有 `SKILL.md`。只能由 Bot 用 `skill` 工具安装和维护，
 * 网页只读。`name`、`description` 取自 `SKILL.md` 的 frontmatter；`files` 含 `SKILL.md` 本身，按路径排序；
 * `size` 是全部文件的字节数之和。`updatedBy` 是最后安装（覆盖）它的 Bot，那个 Bot 被删了时没有。
 */
export type Skill = {
  id: string;
  name: string;
  description: string;
  owner: Owner;
  files: SkillFile[];
  size: number;
  updatedAt: number;
  updatedBy?: string;
};

/**
 * `GET /api/skills/:id` 的响应：技能加上 `SKILL.md` 的内容。`frontmatter` 是开头 `---` 之间的 YAML 原文，
 * `body` 是之后的 Markdown 正文（网页渲染它）。frontmatter 里约定以外的字段原样保留在 `frontmatter` 里，server 不解释。
 */
export type SkillDetail = Skill & { frontmatter: string; body: string };

/** `GET /api/skills/:id/file` 的查询参数：`path` 是 `SkillFile.path`。 */
export type SkillFileQuery = { path: string };

/**
 * 技能里一个文件的内容。文本文件带 `text`（超过 1 MB 的只带前 1 MB，`truncated` 为真）；不是文本的没有 `text`，网页只显示大小。
 */
export type SkillFileContent = { path: string; size: number; text?: string; truncated?: true };

/**
 * 一条连接的状态（D5）：`connected` 已连上；`waiting` 等待凭证（引用的 `${secret:…}` 还有没填的）；`disabled` 已停用；
 * `error` 出错（原因在 `Connection.error`）；`connecting` 正在连（server 刚启动、刚改过、成员刚填了凭证）。
 * 是否连上不落库，以 server 进程里的连接为准，和机器是否在线一样。
 */
export type ConnectionStatus = "connected" | "waiting" | "disabled" | "error" | "connecting";

/**
 * 一条连接的设置，**不带凭证的值**。请求头和环境变量的值是 Bot 写的原文，可能含 `${secret:NAME}`（成员填的凭证）、
 * `${env:NAME}`（server 进程的环境变量）或者直接写的值；`${…}` 不展开，所以这里不会出现凭证本身。
 * - `http`：远程的 MCP 服务，`url` 加请求头。
 * - `stdio`：在 server 那台机器上运行的命令，带参数和环境变量。
 */
export type ConnectionTransport =
  | { kind: "http"; url: string; headers: Record<string, string> }
  | { kind: "stdio"; command: string; args: string[]; env: Record<string, string> };

/** 一条凭证的状态：有没有填、谁在什么时候填的。值本身永远不经过接口。 */
export type ConnectionSecret = {
  name: string;
  filled: boolean;
  filledBy?: string;
  filledAt?: number;
};

/** 连接提供的一个工具：`name` 是 MCP 服务给的原名，`modelName` 是交给模型时用的名字（`mcp__…`）。 */
export type ConnectionTool = { name: string; description?: string; modelName: string };

/**
 * 一条连接（MCP，D5）。只能由 Bot 用 `mcp` 工具添加和维护，网页只读；填凭证是唯一的写接口。
 * - `secrets`：设置里引用到的全部 `${secret:…}`，按名称排序；`status` 是 `waiting` 时其中至少有一条 `filled` 为假。
 * - `tools`：最近一次连上时它提供的工具；从没连上过时是空数组（停用、出错时仍然显示上次的）。
 * - `card`：状态是 `waiting` 时，对话里最近那张还在等的凭证卡片在哪，看板上「去填写」跳到那里；找不到时没有。
 */
export type Connection = {
  id: string;
  name: string;
  owner: Owner;
  transport: ConnectionTransport;
  enabled: boolean;
  status: ConnectionStatus;
  error?: string;
  secrets: ConnectionSecret[];
  tools: ConnectionTool[];
  card?: { chatId: string; messageId: string } | undefined;
  updatedAt: number;
};

/** `PUT /api/connections/:id/secrets/:name` 的请求体：凭证的值，1～10000 个字符，原样保存（不去首尾空白）。 */
export type FillSecretBody = { value: string };

// ---- 看板（D6） ----

/**
 * 团队记忆（Markdown 全文），网页只读，由 Bot 用 `team_memory` 工具改（D6）。`size` 是 UTF-8 字节数；
 * `updatedAt`、`updatedBy`（Bot 的 id）是最后一次改动，从没被 Bot 改过时都没有；改它的 Bot 之后被删了时只有 `updatedAt`。
 */
export type TeamMemory = { text: string; size: number; updatedAt?: number; updatedBy?: string };

/**
 * 一个 Bot 正在做的一件事：一次执行中的任务。`by` 是谁交给它的：成员（在哪条对话里发的消息），或者哪条例行任务触发的。
 * `messageId` 是它的那条回复，点了可以跳过去。
 */
export type BotWork = {
  runId: string;
  chatId: string;
  messageId: string;
  startedAt: number;
  by: { kind: "member"; id: string } | { kind: "routine"; id: string; name: string };
};

/**
 * 看板「概况」里一个 Bot 的那一行（D6）。机器名和在线状态网页从 `Bot.machineId` 和机器列表取，这里不重复。
 * - `work`：正在执行的任务，空数组就是空闲。
 * - `lastActiveAt`：最近一次任务开始的时间，或它在对话里最近一次发言的时间，取较晚的；从没有过时没有。
 * - `nextRoutineAt`：它启用中的例行任务里最近的下一次定时触发；没有时没有。
 * - `counts`：例行任务、它能用的技能（团队共享的加它自己的）、它能用的连接（同上）、成果的条数。
 */
export type BotOverview = {
  botId: string;
  work: BotWork[];
  lastActiveAt?: number;
  nextRoutineAt?: number;
  counts: { routines: number; skills: number; connections: number; deliverables: number };
};

/**
 * `GET /api/overview` 的响应：每个 Bot 一行，顺序和 `GET /api/bots` 相同。
 * 网页在这些事件之后重新取：`run`、`message`、`changed` 的 `bots`、`machines`、`routines`、`skills`、`connections`、`deliverables`。
 */
export type Overview = { bots: BotOverview[] };

// ---- 账号 ----

/**
 * `GET /api/session` 的响应，三种情况：`setup` 是还没有任何账号，网页进首次访问流程（PRD D-4）；
 * `signedOut` 是没登录；`signedIn` 是已登录，带当前成员。
 */
export type SessionState =
  | { state: "setup" }
  | { state: "signedOut" }
  | { state: "signedIn"; member: Member };

/** 登录成功后的响应：`SessionState` 里已登录的那一种。 */
export type SignedIn = Extract<SessionState, { state: "signedIn" }>;

/** 建账号时填的内容，创建第一个账号和用邀请注册都用它。名称 1～40 个字，密码 8～200 个字符。 */
export type AccountBody = { name: string; email: string; password: string };

/** `POST /api/login` 的请求体。 */
export type LoginBody = { email: string; password: string };

/**
 * 新生成的邀请。链接是 `<网页地址>/invite/<token>`，由网页自己拼。`token` 只在这一次返回，server 不存原文；
 * 一条邀请只能注册一个账号，到 `expiresAt` 之后失效。
 */
export type Invite = { token: string; expiresAt: number };

/** 一条邀请是否还能用。不能用时 `reason` 是可以直接显示的原因（不存在、已经用过、过期）。 */
export type InviteStatus = { valid: true; expiresAt: number } | { valid: false; reason: string };

/** `POST /api/password` 的请求体：现在的密码和新密码。新密码的规则和注册时一样，8～200 个字符。 */
export type ChangePasswordBody = { current: string; password: string };

/**
 * 新生成的重置链接（找回密码）。链接是 `<网页地址>/reset/<token>`，由网页自己拼。`token` 只在这一次返回，server 不存原文；
 * 一条只能用一次，到 `expiresAt`（生成后 24 小时）之后失效；给同一个成员再生成一条时，之前没用过的作废。
 */
export type PasswordReset = { token: string; expiresAt: number };

/**
 * 一条重置链接是否还能用。能用时带上是给哪个成员重置的；不能用时 `reason` 是可以直接显示的原因
 * （不存在、已经用过、过期、被新生成的作废了）。
 */
export type ResetStatus =
  | { valid: true; expiresAt: number; member: Member }
  | { valid: false; reason: string };

/** `POST /api/resets/:token/accept` 的请求体：新密码，8～200 个字符。 */
export type ResetPasswordBody = { password: string };

// ---- 机器、Bot ----

/** `PATCH /api/machines/:id` 的请求体。 */
export type RenameMachineBody = { name: string };

/**
 * `POST /api/bots` 的请求体（D1）。`prompt` 可以是空字符串（先空着，之后在对话里告诉它）。`model` 不写就用默认模型。
 * `machineId` 是让它在哪台机器上干活，不写就是「先不安排」（网页上默认选主机，由网页填上主机的 id）。
 */
export type CreateBotBody = {
  name: string;
  prompt: string;
  model?: string;
  machineId?: string;
  /** 选的头像；不写时网页按 id 算一个。 */
  avatar?: BotAvatarLook;
};

/**
 * `PATCH /api/bots/:id` 的请求体，只写要改的字段。`model` 写 `null` 表示改回用默认模型。
 * `machineId` 是换机器（D1），写 `null` 表示取消安排（变成「没有机器」）。它正在执行任务时不能换，409。
 * `thinking` 只认 `off`、`low`、`medium`、`high`，别的值 400；从它的下一次任务开始生效，正在执行的任务不变。
 */
export type UpdateBotBody = {
  name?: string;
  prompt?: string;
  model?: string | null;
  thinking?: Thinking;
  machineId?: string | null;
};

// ---- 对话、消息、任务 ----

/** `POST /api/chats` 的请求体：建一个群聊。 */
export type CreateChatBody = { name: string };

/**
 * `GET /api/chats/:id/messages` 的查询参数。不写 `before` 取最新的一页；往上翻时把手里最早一条消息的 id 作为 `before`。
 * `limit` 默认 50，最大 200。
 */
export type MessagesQuery = { before?: string; limit?: number | undefined };

/**
 * `GET /api/chats/:id/impact` 的响应：删除这个群聊会一起删掉什么。`messages` 是里面的消息条数；
 * `routines` 是把结果发到这个群聊的例行任务（它们属于各自的 Bot，随群聊一起删掉）。
 */
export type ChatImpact = {
  messages: number;
  routines: { id: string; name: string; botId: string }[];
};

/** 一页消息，按时间从早到晚排。`hasMore` 为真表示更早的还有。 */
export type MessagePage = { messages: Message[]; hasMore: boolean };

/**
 * `POST /api/chats/:id/messages` 的请求体。Bot 的对话里这条消息直接交给那个 Bot；群聊里用 `@Bot名` 指定，
 * 可以同时 @ 多个，没有 @ 任何 Bot 的消息不触发任务（PRD C-1、C-2）。
 * `attachments`（D7）是先用 `POST /api/uploads` 上传得到的文件 id，按显示的顺序，最多 10 个；每个只能用在一条消息里。
 * 带附件时 `text` 可以是空字符串（0～20000 个字符），不带时 1～20000 个。
 */
export type SendMessageBody = { text: string; attachments?: string[] };

/** `POST /api/chats/:id/read` 的请求体（D3）：读到了这条消息（打开对话并滚动到底部时，那时最后一条消息的 id）。 */
export type MarkReadBody = { messageId: string };

// ---- 例行任务、团队记忆、设置、模型 ----

/** `PATCH /api/routines/:id` 的请求体：启用或停用。 */
export type UpdateRoutineBody = { enabled: boolean };

/** `POST /api/routines/:id/trigger` 的响应：这次触发的触发标记，对话里这一组消息的 `fireId` 等于它。 */
export type TriggerResult = { fireId: string };

/** `PATCH /api/settings` 的请求体，只写要改的字段。 */
export type UpdateSettingsBody = { defaultModel?: string; timezone?: string };

/**
 * `POST /api/providers/:id/login` 的请求体。`loginId` 由网页生成（一个随机的 UUID；不经 HTTPS 也不在 localhost 打开时浏览器没有 `crypto.randomUUID`，要用 `crypto.getRandomValues` 拼），之后 `/ws` 上这次接入的事件
 * 和回答都带着它；由网页生成是为了在收到第一条事件之前就知道它。`method` 不写、而 provider 有多种接入方式时，第一步是 `choose`。
 */
export type StartLoginBody = { loginId: string; method?: AuthMethod | undefined };

// ---- /ws：server 推给网页的事件，和网页发给 server 的消息 ----

/**
 * `changed` 事件里的资源，每一种对应网页上的一类列表：`bots` 含 Bot 记忆和 `running`；`machines` 含台账副本；
 * `chats` 是对话列表（含未读状态，D3）；`memory` 是团队记忆；`providers` 是模型的接入状态；
 * `deliverables` 是成果（全团队的和每个 Bot 的都重新取，D2）；`skills`（D4）、`connections`（D5，含状态和工具清单）。
 */
export type ChangedResource =
  | "machines"
  | "bots"
  | "chats"
  | "members"
  | "settings"
  | "memory"
  | "providers"
  | "deliverables"
  | "skills"
  | "connections";

/**
 * server 经 `/ws` 推给网页的一条事件（一条 WebSocket 消息是一个 JSON）。连接用登录的 cookie 鉴权，没登录时握手被拒绝。
 * 除 `login`、`read` 以外的事件发给所有在线的网页。事件只管连上之后发生的事：断线重连后，网页要把手里的数据重新取一遍。
 *
 * - `message`：对话里多了一条消息。成员发的、例行任务触发的指令、Bot 的回复（任务开始时，这时 `parts` 为空）、
 *   机器离线时的提示都是它。发消息的人自己也会收到，按 `id` 去重。
 * - `part.delta`：给消息的第 `index` 段追加文字；这一段还不存在时，先建一段空的文字再追加。只用于实时显示。
 * - `part`：消息的第 `index` 段现在是 `part`，这一段已经存在就整段换掉。一段文字写完、工具调用开始
 *   （`state` 是 `running`）、工具调用结束（带结果）时各发一次。任务结束之后也可能有：成果被删（D2）、凭证卡片状态变了（D5），
 *   这时改的是已经入库的消息。
 * - `run`：任务状态变了：结束、失联、失联后恢复。`messageId` 是它对应的那条回复，`botId` 用来更新侧栏里的「执行中」标记。
 * - `machine`：机器上线或下线。机器被移除时发 `changed: machines`，上面有 Bot 的还发 `changed: bots`（它们变成「没有机器」，D1）。
 * - `changed`：某一类数据变了，网页重新取对应的列表（见 `ChangedResource`）。`routines` 带 `botId`，只需要重新取这个 Bot 的。
 * - `login`：接入模型的下一步，只发给发起这次接入的那个登录会话的连接。网页只处理自己发起的 `loginId`。
 * - `read`（D3）：当前成员把某条对话读到了 `readAt`，只发给这个成员的全部连接（包括别的浏览器），网页据此改 `Chat` 的未读状态。
 *   标记已读的那个浏览器自己也会收到。
 */
export type ServerEvent =
  | { type: "message"; message: Message }
  | { type: "part.delta"; chatId: string; messageId: string; index: number; text: string }
  | { type: "part"; chatId: string; messageId: string; index: number; part: Part }
  | { type: "run"; chatId: string; messageId: string; botId: string; run: Run }
  | { type: "machine"; machineId: string; online: boolean; lastSeenAt: number }
  | { type: "changed"; resource: ChangedResource }
  | { type: "changed"; resource: "routines"; botId: string }
  | { type: "read"; chatId: string; readAt: number; unread: boolean }
  | { type: "login"; loginId: string; providerId: string; step: LoginStep };

/** 网页对接入模型某一步的回答：`choose` 答接入方式的 `id`，`prompt` 答填的内容，`select` 答选中的那一项，`open-url` 答粘贴回来的地址。 */
export type LoginAnswer = { type: "login.answer"; loginId: string; value: string };

/** 取消一次还没结束的接入（用户关了弹窗）。已经结束的忽略。 */
export type LoginCancel = { type: "login.cancel"; loginId: string };

/** 网页经 `/ws` 发给 server 的消息。发消息、停止任务这些操作走 HTTP，不走这里。 */
export type ClientMessage = LoginAnswer | LoginCancel;

// ---- 全部 HTTP 接口 ----

/**
 * v1 的全部 HTTP 接口：键是「方法 路径」，`body` 是请求体（没有这个字段就是不带请求体），`query` 是查询参数，
 * `response` 是成功时的响应体。成功一律 200。路径里 `:xxx` 是对应资源的 id。
 * 除注明「不用登录」的以外都要登录。模型转发 `POST /api/stream` 给 runner 用，格式由 pi 决定，不在这里。
 */
export type Api = {
  /** 不用登录。server 是否在运行。 */
  "GET /api/health": { response: Ok };

  /** 不用登录。网页打开时先调它，决定显示首次访问流程、登录页还是正常页面。 */
  "GET /api/session": { response: SessionState };
  /** 不用登录。创建第一个账号并登录。已经有账号时 409。 */
  "POST /api/setup": { body: AccountBody; response: SignedIn };
  /** 不用登录。邮箱或密码不对时 401，不区分是哪一个不对。 */
  "POST /api/login": { body: LoginBody; response: SignedIn };
  /** 不用登录。让当前的登录会话失效并清掉 cookie；本来就没登录也返回成功。 */
  "POST /api/logout": { response: Ok };
  /** 成员列表，按加入的先后排。 */
  "GET /api/members": { response: Member[] };
  /** 生成一条邀请。 */
  "POST /api/invites": { response: Invite };
  /** 不用登录。邀请页打开时调它；邀请不存在、用过、过期都是 200 加 `valid: false`。 */
  "GET /api/invites/:token": { response: InviteStatus };
  /** 不用登录。用邀请注册并登录。邀请不能用时 410；邮箱已经注册过时 409，这时邀请还能再用。 */
  "POST /api/invites/:token/accept": { body: AccountBody; response: SignedIn };
  /**
   * 改自己的密码。现在的密码不对时 400（原因里写明）。成功后这个成员别的登录会话全部失效（它们的 `/ws` 也断开），
   * 当前这个保留；别人给他生成的、还没用过的重置链接一并作废。
   */
  "POST /api/password": { body: ChangePasswordBody; response: Ok };
  /**
   * 移除一个成员（PRD A-2：任何成员都可以）：账号删除，他的登录会话立即失效、`/ws` 断开；他生成的、还没用过的邀请和重置链接作废。
   * 他在对话里说过的话留着。不能移除自己，409；没有这个成员时 404。成功后发 `changed: members`。
   */
  "DELETE /api/members/:id": { response: Ok };
  /** 给别的成员生成一条重置链接（找回密码）。给自己生成时 409（改自己的密码用 `POST /api/password`）；没有这个成员时 404。 */
  "POST /api/members/:id/reset": { response: PasswordReset };
  /** 不用登录。重置页打开时调它；链接不存在、用过、过期、被作废都是 200 加 `valid: false`。 */
  "GET /api/resets/:token": { response: ResetStatus };
  /**
   * 不用登录。用重置链接设新密码并登录。链接不能用时 410。成功后这个成员原有的登录会话全部失效（`/ws` 断开），
   * 只剩这次新开的。两个请求同时用同一条链接时只有一个成功。
   */
  "POST /api/resets/:token/accept": { body: ResetPasswordBody; response: SignedIn };

  /** 机器列表，主机排第一，其余按加入的先后排。 */
  "GET /api/machines": { response: Machine[] };
  /** 改名。 */
  "PATCH /api/machines/:id": { body: RenameMachineBody; response: Machine };
  /**
   * 移除机器（D1）：上面的 Bot 不删，变成「没有机器」，它们的对话、记忆、例行任务、成果、技能、连接都保留；
   * 机器上执行中的任务标成失败。主机不能移除，409。成功后发 `changed: machines`，有 Bot 被影响时还有 `changed: bots`。
   */
  "DELETE /api/machines/:id": { response: Ok };

  /** Bot 列表，按新建的先后排。 */
  "GET /api/bots": { response: Bot[] };
  /** 新建 Bot，同时建好它自己的对话。名称和别的 Bot 重复（不区分大小写）时 409；`machineId` 指的机器不存在时 404。 */
  "POST /api/bots": { body: CreateBotBody; response: Bot };
  /**
   * 编辑 Bot。重名时 409；换的机器不存在时 404；它有正在执行的任务时换机器 409（「它正在执行任务，等它做完或者先停止，再换机器」），
   * 这时请求里别的字段也不改。换机器后对话、记忆、例行任务、技能、连接、成果都不变，旧机器上的工作日志留在旧机器上（D1）。
   */
  "PATCH /api/bots/:id": { body: UpdateBotBody; response: Bot };
  /** 删除 Bot，连同它自己的对话、例行任务、成果、它自己的技能和连接；它在群聊里说过的话留着。正在执行的任务先停止。 */
  "DELETE /api/bots/:id": { response: Ok };

  /** 对话列表：每个 Bot 自己的对话和全部群聊，带当前成员的未读状态（D3）。 */
  "GET /api/chats": { response: Chat[] };
  /**
   * 标记已读（D3）：当前成员把这条对话读到 `messageId` 那条（含）。只会往后推，比已经读到的更早时什么都不改、照样成功。
   * 没有这个对话 404；`messageId` 不是这个对话里的消息 400。成功后给这个成员的全部连接发 `read` 事件，响应是新的未读状态。
   */
  "POST /api/chats/:id/read": { body: MarkReadBody; response: ReadState };
  /** 建一个群聊。 */
  "POST /api/chats": { body: CreateChatBody; response: Chat };
  /** 删除群聊会一起删掉什么，确认弹窗用。没有这个对话时 404；是 Bot 自己的对话时 409。 */
  "GET /api/chats/:id/impact": { response: ChatImpact };
  /**
   * 删除一个群聊，连同里面的全部消息和把结果发到这里的例行任务；在这里执行中的任务先停止。任何成员都可以。
   * Bot 自己的对话不能删（它跟着 Bot 走），409；没有这个对话时 404。成功后发 `changed: chats`，有例行任务被删时还有 `changed: routines`。
   */
  "DELETE /api/chats/:id": { response: Ok };
  /** 分页取一个对话里的消息。 */
  "GET /api/chats/:id/messages": { query: MessagesQuery; response: MessagePage };
  /**
   * 发一条消息，返回存下来的这条消息。被唤醒的 Bot 的回复随后从 `/ws` 来；
   * Bot 正在这个对话里执行时，这条消息算插话，不会有新的回复（PRD C-4）。
   * 附件（D7）：超过 10 个、有不认识的 id、某个 id 已经用在别的消息里时 400，消息不存。发消息的人自己读到了这条（D3）。
   */
  "POST /api/chats/:id/messages": { body: SendMessageBody; response: Message };

  /** 停止一次任务，任何成员都可以（PRD C-5）。任务已经结束时也返回成功。 */
  "POST /api/runs/:id/stop": { response: Ok };

  /** 一个 Bot 名下的例行任务，按创建的先后排。 */
  "GET /api/bots/:id/routines": { response: Routine[] };
  /** 启用或停用。 */
  "PATCH /api/routines/:id": { body: UpdateRoutineBody; response: Routine };
  /** 删除。 */
  "DELETE /api/routines/:id": { response: Ok };
  /** 立即触发一次，和到点触发一样，只是那条指令的作者里 `via` 是 `manual`。停用的也可以触发。 */
  "POST /api/routines/:id/trigger": { response: TriggerResult };

  /** 读团队记忆（D6：只读，由 Bot 用 `team_memory` 工具改）。 */
  "GET /api/memory": { response: TeamMemory };

  /** 看板「概况」（D6）。 */
  "GET /api/overview": { response: Overview };

  /**
   * D2：全团队的成果，最新的在前。分页见 `DeliverablesQuery`：写了 `limit` 时最多返回这么多，返回的不足 `limit` 份就是取完了。
   * `before` 不是现有成果的 id 时 400。
   */
  "GET /api/deliverables": { query: DeliverablesQuery; response: Deliverable[] };
  /** D2：一个 Bot 交付过的成果，最新的在前。没有这个 Bot 时 404。 */
  "GET /api/bots/:id/deliverables": { response: Deliverable[] };
  /**
   * D2：删除一份成果，连同 server 上存的文件。对话里那张卡片改成「已删除」（`part` 事件）。没有时 404。
   * 成功后发 `changed: deliverables`。
   */
  "DELETE /api/deliverables/:id": { response: Ok };
  /** D2：server 上存着的文件一共占多大（PRD F-1，设置页的「团队」里显示）。 */
  "GET /api/files/usage": { response: FileUsage };

  /** D4：全部技能（团队共享的和各个 Bot 自己的），先团队共享的，再按 Bot 新建的先后，同一归属内按名称排。 */
  "GET /api/skills": { response: Skill[] };
  /** D4：一条技能的详情。没有时 404。 */
  "GET /api/skills/:id": { response: SkillDetail };
  /** D4：技能里一个文件的内容。没有这条技能或这个文件时 404。 */
  "GET /api/skills/:id/file": { query: SkillFileQuery; response: SkillFileContent };

  /** D5：全部连接，排法同技能。 */
  "GET /api/connections": { response: Connection[] };
  /**
   * D5：成员填一条凭证（连接上唯一的写接口）。值只存在 server 上，不进对话记录、不进模型的上下文、不到机器上。
   * 没有这条连接 404；它的设置里没有引用这个名称 404；值是空的或超过 10000 个字符 400。已经填过的直接换成新的。
   * 成功后：引用它的、还在等的凭证卡片都改成 `filled`（`part` 事件）；server 随即去连这条连接，连的结果以这个 Bot 的名义
   * 在最近那张卡片所在的对话里发一条 `secret-filled` 消息（`message` 事件），不唤醒 Bot；发 `changed: connections`。
   * 响应在存下之后就返回，不等连接的结果。
   */
  "PUT /api/connections/:id/secrets/:name": { body: FillSecretBody; response: Ok };

  /** 读设置。 */
  "GET /api/settings": { response: Settings };
  /** 改默认模型或默认时区。模型不在可用的模型里、时区不是合法的 IANA 时区名时 400。 */
  "PATCH /api/settings": { body: UpdateSettingsBody; response: Settings };
  /**
   * 更换加入密钥：生成一把新的存进数据库，立刻生效，返回新的设置。已经连着的机器不受影响，它们下次重新连接时
   * 必须用新密钥；主机 runner 下次被 server 拉起时自动用新的。加入密钥来自环境变量 `MINIBOT_JOIN_KEY` 时 409。
   * 成功后发 `changed: settings`。
   */
  "POST /api/settings/join-key": { response: Settings };

  /** pi 支持的全部 provider 和各自是否已接入。 */
  "GET /api/providers": { response: Provider[] };
  /** 开始接入一个 provider。立即返回，过程中的每一步从 `/ws` 的 `login` 事件来。 */
  "POST /api/providers/:id/login": { body: StartLoginBody; response: Ok };
  /** 退出一个 provider：删掉 server 上它的凭证。默认模型是它的模型时，默认模型一并清空。 */
  "POST /api/providers/:id/logout": { response: Ok };
};

/**
 * 不是 JSON 的 HTTP 接口：文件的下载、预览和上传（D2、D7）。网页不经 `lib/api.ts` 的 `api()`，下载和预览直接把地址放进
 * `<a href>`、`<img src>`；上传用 `XMLHttpRequest`（要显示进度时）或 `fetch`。都要登录，出错时响应体仍是 `ApiError`。
 */
export type RawApi = {
  /**
   * 下载或预览一个文件（成果或附件）。响应体是文件内容，`Content-Type` 是 `FileRef.mime`（文本类加 `; charset=utf-8`）。
   * 不带 `inline` 时是下载（`Content-Disposition: attachment`，文件名是 `FileRef.name`）；`inline=1` 时是预览（`inline`）。
   * 没有这个文件（从没有过、成果被删了、消息被删了）时 404。
   */
  "GET /api/files/:id": { query: { inline?: "1" } };
  /**
   * 上传一个附件（D7），之后在 `SendMessageBody.attachments` 里用它的 id。请求体是文件的原始内容（不是 multipart）；
   * `Content-Type` 是文件的类型（浏览器给的，没有时写 `application/octet-stream`）；文件名放在请求头 `X-File-Name`，
   * 用 `encodeURIComponent` 编码，1～255 个字符。响应是 JSON 的 `FileRef`。
   * 超过 20 MB 时 413（不存）；没有文件名 400。上传了但 24 小时内没有用在消息里的会被删掉。
   */
  "POST /api/uploads": { response: FileRef };
};

/** 某个接口成功时的响应体类型，如 `ApiResponse<"GET /api/session">`。 */
export type ApiResponse<K extends keyof Api> = Api[K]["response"];

/** 某个接口的请求体类型；这个接口不带请求体时是 `undefined`。 */
export type ApiBody<K extends keyof Api> = Api[K] extends { body: infer B } ? B : undefined;
