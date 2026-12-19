/**
 * runner ↔ server 的消息类型与校验（PRD 6.3 节）。server、runner 和 web 都从这里取，不各写一份。
 *
 * 消息都是 WebSocket 上的一条 JSON，用 `type` 区分。runner 发出的 `event` 和 `done` 带任务内递增的 `seq`：
 * server 收到 `done` 后回 `ack`，runner 才丢掉这个任务的缓存；断线重连时 server 在 `welcome` 里告诉 runner
 * 每个任务已经收到哪一条，runner 只补发之后的。模型请求不走这里，走 HTTP 的 `/api/stream`。
 *
 * `call` 和 `result` 是一问一答，不带 `seq`：runner 重连后把还没等到 `result` 的 `call` 原样再发一遍，
 * server 按 `callId` 去重，同一次调用只执行一次。由 server 执行的工具都走它：`routine`、`skill`、`mcp`、`team_memory`
 * 和连接（MCP）提供的工具（`mcp_tool`）。
 *
 * 文件不走 WebSocket，走几个用任务令牌鉴权的 HTTP 接口（和 `/api/stream` 同一套，见本文件「任务令牌的 HTTP 接口」一节）：
 * 交付成果、上传和取用技能、下载附件。runner 不为「交付了一个文件」「要一张凭证卡片」发事件：前者由 server 在收到上传时、
 * 后者由 server 在处理 `mcp` 调用时，自己把对应的段落加进 Bot 的回复（`Part` 的 `deliverable`、`secret`）。
 *
 * 校验只管字段齐不齐、类型对不对。cron 写得对不对、时间是否已经过去这类要看内容的检查留给 server 的处理函数：
 * 那里能把原因回给模型，而这里校验不过的消息只会被丢掉。
 */

/** 协议版本。消息格式有不兼容的改动时加一，server 会拒绝版本不同的 runner。 */
export const PROTOCOL_VERSION = 2;

/**
 * server 拒绝 runner 时用的关闭码：加入密钥或机器凭证不对、这台机器已被移除、协议版本不同，或同一台机器有了新连接。
 * runner 收到后退出，不重连。原因写在关闭帧里，WebSocket 限制它最多 123 个字节（一个汉字占 3 个）。
 */
export const REJECT_CODE = 4001;

/**
 * 握手时被拒绝的几种原因，server 原样写进关闭帧，runner 按它们打印接下来该怎么做。
 * - `joinKey`：新机器带的加入密钥不对。
 * - `credential`：报的机器在 server 上有，但机器凭证不对。
 * - `unknown`：带着机器凭证，但 server 上没有这台机器：已经被移除，或者凭证是别的 server 发的。
 * - `taken`：新机器报的机器 id 在 server 上已经有一台机器。
 * - `notHost`：用加入密钥加入时说自己是主机。主机 runner 只能由 server 自己拉起。
 * - `removed`：连着的时候被成员在网页上移除。
 */
export const REJECT_REASON = {
  joinKey: "加入密钥不对",
  credential: "机器凭证不对",
  unknown: "server 上没有这台机器：已被移除，或者凭证不是这个 server 发的",
  taken: "这个机器 id 已经有一台机器，要用它的机器凭证连接",
  notHost: "只有 server 自己拉起的 runner 能作为主机加入",
  removed: "这台机器已经从 minibot 里移除，它的机器凭证已作废",
} as const;

/**
 * Bot 的思考强度：默认、低、中、高，对应 pi 的 `ThinkingLevel` 的 `off`、`low`、`medium`、`high`（pi 另有的 `minimal`、`xhigh` 不用）。
 * `off` 只是不带思考参数，模型按自己的默认来：有的模型（如 opencode-go 的 deepseek-v4.1-flash）不带参数也会思考。
 * 每个 Bot 一个值，默认 `off`。
 */
export const THINKING_LEVELS = ["off", "low", "medium", "high"] as const;

/** `THINKING_LEVELS` 里的一档。 */
export type Thinking = (typeof THINKING_LEVELS)[number];

/** 是不是 `THINKING_LEVELS` 里的一档。别的字符串（包括 pi 的 `minimal`、`xhigh`）和非字符串都不算。 */
export function isThinking(value: unknown): value is Thinking {
  return (THINKING_LEVELS as readonly unknown[]).includes(value);
}

/** 任务结束时的状态。 */
export type JobStatus = "succeeded" | "failed" | "cancelled";

/**
 * 任务执行中的一条事件。`delta` 是文字增量，只给网页实时显示；`text` 是一段完整的文字，
 * 与 `tool_start`、`tool_end` 一起组成 server 入库的回复。`tool_end.output` 已截断到 4 KB。
 */
export type JobEvent =
  | { kind: "delta"; text: string }
  | { kind: "text"; text: string }
  | { kind: "tool_start"; id: string; name: string; args: unknown }
  | { kind: "tool_end"; id: string; ok: boolean; output: string };

/**
 * runner 连上后发的第一条消息。`machineId` 在机器首次加入时由 runner 生成，改名不变；
 * `host` 表示这是 server 自己拉起的主机 runner；`running` 是还没收到 `ack` 的任务 id；`ledger` 是台账全文。
 *
 * `joinKey` 和 `credential` 恰好有一个：已经加入过的机器用 server 发给它的机器凭证（`Welcome.credential`）证明自己是这台机器；
 * 还没有机器凭证的是一台新机器，用加入密钥加入（主机 runner 用 server 拉起它时给的那一把）。
 */
export type Hello = {
  type: "hello";
  protocol: number;
  joinKey?: string;
  credential?: string;
  machineId: string;
  name: string;
  os: string;
  arch: string;
  version: string;
  host: boolean;
  running: string[];
  ledger: string;
};

/** 任务的一条事件，`seq` 从 1 开始，同一任务内递增。 */
export type EventMessage = { type: "event"; jobId: string; seq: number; event: JobEvent };

/** 任务结束，是这个任务的最后一条消息。`ledger`、`memory`（Bot 记忆）只在本次任务改了它们时带上全文。 */
export type Done = {
  type: "done";
  jobId: string;
  seq: number;
  status: JobStatus;
  error?: string;
  ledger?: string;
  memory?: string;
};

/**
 * 例行任务的定时触发：`cron` 是 5 段的 cron 表达式；`at` 是一次性的时间（ISO 8601），触发后例行任务自动删除。
 * `at` 不带时区偏移时，和 `cron` 一样按 `timezone`（IANA 时区名）解释；`timezone` 不写就用团队默认时区。
 */
export type RoutineSchedule =
  | { cron: string; at?: undefined; timezone?: string }
  | { at: string; cron?: undefined; timezone?: string };

/**
 * `routine` 工具的参数（PRD 4.6 节）。操作的都是发起调用的那个 Bot 名下的例行任务，发到哪个对话由 server 按任务所在的对话决定，
 * 所以这里没有 Bot 和对话。
 * - `create`：`schedule` 和 `webhook: true` 至少有一样。
 * - `update`：只带要改的字段。`schedule: null` 表示去掉定时触发，`webhook: false` 表示关掉 webhook；
 *   改完之后是否还剩一种触发方式，这里判断不了，由 server 检查。
 */
export type RoutineArgs =
  | {
      action: "create";
      name: string;
      instruction: string;
      schedule?: RoutineSchedule;
      webhook: boolean;
    }
  | { action: "list" }
  | {
      action: "update";
      id: string;
      name?: string;
      instruction?: string;
      schedule?: RoutineSchedule | null;
      webhook?: boolean;
    }
  | { action: "delete"; id: string };

/** 技能和连接的归属，从 Bot 的角度说：`team` 是团队共享的，`bot` 是发起调用的这个 Bot 自己的。 */
export type OwnerArg = "team" | "bot";

/**
 * `skill` 工具里由 server 执行的动作（D4）。取用（`use`）不走 `call`：runner 直接经 HTTP 取这条技能的全部文件（`SKILL_PATH`）。
 * - `install`：把先上传好的技能文件夹（`SKILL_UPLOAD_PATH` 返回的 `uploadId`）装成技能。server 按 Agent Skills 的规则校验，
 *   不合规时失败并写明违反了哪条；同名同归属的已经存在时覆盖。`owner` 不写是 `bot`。
 * - `list`：它能用的全部技能（团队共享的加它自己的），带归属。
 * - `remove`、`move`：`owner` 是要操作的那一条的归属，不写时按同名时的优先级（先找它自己的，再找团队的）；`move` 的 `to` 是新的归属，
 *   新归属下已经有同名的时失败。
 */
export type SkillArgs =
  | { action: "install"; uploadId: string; owner?: OwnerArg }
  | { action: "list" }
  | { action: "remove"; name: string; owner?: OwnerArg }
  | { action: "move"; name: string; owner?: OwnerArg; to: OwnerArg };

/**
 * 一条连接怎么连（D5）。请求头、环境变量的值可以写 `${secret:NAME}`（要成员填的凭证）、`${env:NAME}`（server 进程的环境变量）
 * 或者直接写的值，server 保存原文、用到时才展开。
 */
export type McpTransportArgs =
  | { kind: "http"; url: string; headers?: Record<string, string> }
  | { kind: "stdio"; command: string; args?: string[]; env?: Record<string, string> };

/**
 * `mcp` 工具的参数（D5）。`name` 是连接的名称，同一归属下唯一；`owner` 的含义同 `SkillArgs`（`add` 不写是 `bot`）。
 * - `add`：新建并立即去连。引用了还没填的 `${secret:…}` 时状态是「等待凭证」，server 在回复里为每条加一张凭证卡片。
 * - `update`：只带要改的部分；`transport` 整个替换（要改请求头就把完整的 `transport` 再写一遍）。
 * - `request_secret`：再要一张卡片，用来换凭证。`secret` 是凭证的名称，`hint` 是一句去哪里拿。
 * - `secretHints`：`add`、`update` 时给新引用的凭证各写一句去哪里拿（键是凭证的名称），写在凭证卡片上。
 * - 改动成功后 server 在 `result.mcpTools` 里带回这个 Bot 现在能用的全部连接工具，runner 在这次任务里换上。
 */
export type McpArgs =
  | {
      action: "add";
      name: string;
      transport: McpTransportArgs;
      owner?: OwnerArg;
      secretHints?: Record<string, string>;
    }
  | { action: "list" }
  | {
      action: "update";
      name: string;
      owner?: OwnerArg;
      transport?: McpTransportArgs;
      rename?: string;
      secretHints?: Record<string, string>;
    }
  | { action: "remove" | "enable" | "disable" | "reconnect"; name: string; owner?: OwnerArg }
  | { action: "request_secret"; name: string; owner?: OwnerArg; secret: string; hint?: string };

/**
 * 调用连接（MCP）提供的一个工具（D5）。`name` 是 `job.mcpTools` 里的 `name`（交给模型的名字），server 按这次任务下发的清单
 * 找到是哪条连接的哪个工具；`arguments` 原样交给 MCP 服务。
 */
export type McpToolArgs = { name: string; arguments: Record<string, unknown> };

/**
 * `team_memory` 工具的参数（D6）。`append` 在末尾另起一段追加；`replace` 把 `old` 换成 `new`，`old` 必须在全文里恰好出现一次
 * （和 `edit` 工具的规则一样），`new` 可以是空字符串（删掉那一段）。
 */
export type TeamMemoryArgs =
  | { action: "read" }
  | { action: "append"; text: string }
  | { action: "replace"; old: string; new: string };

/** 每种由 server 执行的工具和它的参数。`call` 的 `tool` 是这里的键。 */
export type CallArgs = {
  routine: RoutineArgs;
  skill: SkillArgs;
  mcp: McpArgs;
  mcp_tool: McpToolArgs;
  team_memory: TeamMemoryArgs;
};

/** 由 server 执行的工具。 */
export type CallTool = keyof CallArgs;

/**
 * Bot 调用了需要 server 执行的工具。`callId` 由 runner 生成，每次调用不同；重连后补发的 `call` 带着原来的 `callId`。
 * `tool` 和 `args` 一一对应（见 `CallArgs`）。
 */
export type Call = {
  [T in CallTool]: { type: "call"; jobId: string; callId: string; tool: T; args: CallArgs[T] };
}[CallTool];

/** runner 发给 server 的消息。 */
export type RunnerMessage = Hello | EventMessage | Done | Call;

/**
 * server 对 `hello` 的回复。`acked` 是 `hello.running` 里每个任务 server 已收到的最大 `seq`，不认识的任务是 0。
 * `credential` 只在一台新机器用加入密钥加入时有：这台机器的机器凭证，server 只存它的哈希，不会再发第二次，
 * runner 要存下来，以后每次连接都用它。
 */
export type Welcome = { type: "welcome"; acked: Record<string, number>; credential?: string };

/**
 * 模型的元数据，取自 server 上 pi 的模型目录，去掉了 `headers`。runner 原样交给 pi，
 * 自己只读 `contextWindow` 和 `input`（`input` 里有 `image` 表示这个模型支持图片输入，D7 据此决定图片附件给不给模型看）；
 * 转发时 server 按 `provider` 和 `id` 重新查一次，不信任这里的其他字段。
 */
export type JobModel = {
  provider: string;
  id: string;
  contextWindow: number;
  input?: string[];
} & Record<string, unknown>;

/** 这个 Bot 能用的一条技能（D4），只有名称和说明，写进系统提示词；正文等它用 `skill` 的 `use` 时再取。 */
export type JobSkill = { name: string; description: string; owner: OwnerArg };

/**
 * 这个 Bot 这次任务能用的一个连接（MCP）工具（D5）。`name` 是交给模型的名字（`mcpToolName` 生成，带连接的名称，不和别的工具重名）；
 * `description` 和 `parameters`（JSON Schema）取自 MCP 服务；`connection`、`tool` 是连接的名称和 MCP 服务给的原名，写进说明里给模型看；
 * `connectionId` 是连接的 id，server 用它填工具调用的 `mcp` 字段，runner 不用。
 */
export type JobMcpTool = {
  name: string;
  connectionId: string;
  description: string;
  parameters: Record<string, unknown>;
  connection: string;
  tool: string;
};

/**
 * 触发这次任务的那条消息里的一个附件（D7）。runner 用 `ATTACHMENT_PATH` 下载到 `attachments/<messageId>/<name>`，
 * 在交给模型的那条消息里写明路径。
 */
export type JobAttachment = {
  id: string;
  messageId: string;
  name: string;
  size: number;
  mime: string;
};

/**
 * 一次任务。`token` 用于 `/api/stream` 和「任务令牌的 HTTP 接口」鉴权，任务结束后失效；`prompt` 是 server 拼好的用户消息
 * （对话里的新消息加上这次的指令）；`sessionId` 决定 runner 接着哪个会话文件：相同的接着同一段上下文。
 * - `teamMemory`：团队记忆全文。
 * - `botMemory`：这个 Bot 的记忆全文，主本在 server（D1）。runner 把它写成机器上的 `bots/<botId>/memory.md`；
 *   同一个 Bot 在这台机器上还有别的任务在执行时不覆盖（本地的更新），任务结束时有变化就在 `done.memory` 里报回全文。
 * - `skills`：它能用的全部技能的名称和说明（D4）；`mcpTools`：它这次能用的连接工具（D5）；
 *   `attachments`：触发这次任务的消息里的附件（D7，作为背景带上的旧消息里的附件不在这里）。都可以是空数组。
 * - `machineName`：这台机器在 server 上的名称（成员在网页上改过的名字，对话里的「换到了 …」用的也是它）。
 *   runner 写进系统提示词；没有这个字段时用 runner 自己的 `--name`。
 * - `thinking`：这次任务的思考强度，runner 作为 pi 的 `thinkingLevel` 交给主任务（压缩上下文的那次请求不思考）。
 *   Bot 设成「默认」、或者这次用的模型不支持思考（pi 模型目录里 `reasoning` 为假）时没有这个字段，等于 `off`。
 */
export type Job = {
  type: "job";
  jobId: string;
  sessionId: string;
  token: string;
  machineName?: string;
  bot: { id: string; name: string; prompt: string };
  model: JobModel;
  thinking?: Thinking;
  teamMemory: string;
  botMemory: string;
  skills: JobSkill[];
  mcpTools: JobMcpTool[];
  attachments: JobAttachment[];
  prompt: string;
};

/**
 * 插话：把 `text` 作为用户消息插进正在执行的任务。任务已结束时 runner 忽略它。
 * `attachments`（D7）是这条插话的消息里的附件，runner 和 `job.attachments` 一样下载、写明路径；之后这次任务可以用
 * `ATTACHMENT_PATH` 下载它们。没有附件时没有这个字段。
 */
export type Steer = { type: "steer"; jobId: string; text: string; attachments?: JobAttachment[] };

/** 停止任务。任务已结束时 runner 忽略它。 */
export type Abort = { type: "abort"; jobId: string };

/** server 已收到任务的 `done`，runner 可以丢掉这个任务的缓存。 */
export type Ack = { type: "ack"; jobId: string };

/** 工具结果里的一张图片（MCP 工具可能返回图片）。`data` 是 base64，`mime` 如 `image/png`。 */
export type ResultImage = { mime: string; data: string };

/**
 * 对一次 `call` 的回复。`content` 和 `error` 都是给模型看的文字，runner 原样作为工具结果。
 * MCP 工具的结果：文字部分拼成 `content`（server 截到 `RESULT_TEXT_MAX` 个字符，截掉的写明），图片放进 `images`
 * （最多 `RESULT_IMAGES_MAX` 张，每张不超过 `RESULT_IMAGE_MAX_BYTES`，多的丢掉并在文字里写明）；
 * MCP 服务报告出错（`isError`）时是 `ok: false`，`error` 是它给的文字。
 * `mcpTools` 只有 `mcp` 工具改动了连接时才有：这个 Bot 现在能用的全部连接工具，runner 在这次任务里换上（D5）。
 */
export type Result =
  | {
      type: "result";
      callId: string;
      ok: true;
      content: string;
      images?: ResultImage[];
      mcpTools?: JobMcpTool[];
    }
  | { type: "result"; callId: string; ok: false; error: string };

/** server 发给 runner 的消息。 */
export type ServerMessage = Welcome | Job | Steer | Abort | Ack | Result;

// ---- 任务令牌的 HTTP 接口（runner → server） ----
//
// 和 `/api/stream` 一样用任务令牌鉴权：请求头 `Authorization: Bearer <job.token>`，任务结束后令牌失效。
// 失败时状态码不是 2xx，响应体是 `{ "error": "原因" }`，原因是一句给模型看的中文，runner 原样作为工具的失败结果：
// 401 令牌无效或任务已结束；400 请求不对；404 没有这个东西；413 超过大小上限。

/** 单个文件（成果、附件）的大小上限，字节。 */
export const FILE_MAX_BYTES = 20 * 1024 * 1024;

/** 一条消息最多带几个附件。 */
export const ATTACHMENTS_MAX = 10;

/**
 * 交付一份成果（D2）：`POST`，请求体是文件的原始内容。请求头：`X-File-Name` 文件名（`encodeURIComponent` 编码，1～255 个字符）、
 * `X-Tool-Call-Id` 这次 `deliver` 工具调用的 id（server 用它把成果和那次工具调用对上；卡片加在回复末尾）、可选的 `X-Note` 一句说明（同样编码，最多 500 个字符）、
 * `Content-Type`（runner 按扩展名猜，猜不出写 `application/octet-stream`）。超过 `FILE_MAX_BYTES` 时 413。
 * 成功时响应 `DeliverResponse`。
 */
export const DELIVER_PATH = "/api/runner/deliver";

/** 交付成功时的响应。 */
export type DeliverResponse = { id: string; name: string; size: number };

/** 技能里单个文件的大小上限，字节。 */
export const SKILL_FILE_MAX_BYTES = 5 * 1024 * 1024;

/** 一条技能全部文件加起来的大小上限，字节。 */
export const SKILL_MAX_BYTES = 8 * 1024 * 1024;

/** 一条技能最多几个文件。 */
export const SKILL_FILES_MAX = 200;

/**
 * 一条技能的全部文件，上传和取用都用这个 JSON。`path` 是相对技能文件夹的路径，用 `/` 分隔，不能有 `..`、不能是绝对路径；
 * `executable` 是有没有执行权限（脚本要保持可执行）；`data` 是 base64 编码的内容。必须有 `SKILL.md`。
 * `folder` 只在上传时带：机器上那个文件夹的名字，server 用它检查 `name` 和文件夹同名；取用时没有。
 */
export type SkillBundle = {
  files: { path: string; executable: boolean; data: string }[];
  folder?: string;
};

/**
 * 上传一个技能文件夹（D4 的 `install` 第一步）：`POST`，请求体是 `SkillBundle`。超过 `SKILL_FILE_MAX_BYTES`、`SKILL_MAX_BYTES`、
 * `SKILL_FILES_MAX` 时 413，写明超的是哪一项。这一步只存下内容、不校验技能的规则；成功时响应 `{ "uploadId": "…" }`，
 * 再用 `skill` 的 `install` 调用（`call`）装上。上传的内容只在这次任务里有效。
 */
export const SKILL_UPLOAD_PATH = "/api/runner/skill-uploads";

/**
 * 取用一条技能（D4 的 `use`）：`GET <SKILL_PATH>/<name>`，可带查询参数 `owner=team|bot`，不带时按同名时的优先级（先它自己的）。
 * 这个 Bot 用不到这条技能时 404。成功时响应 `SkillBundle`，runner 把它写到机器上（先清空）：团队共享的写进 `skills/<name>/`，Bot 自己的写进 `bots/<botId>/skills/<name>/`，
 * 把 `SKILL.md` 的正文和这个目录的路径交给模型。
 */
export const SKILL_PATH = "/api/runner/skills";

/**
 * 下载一个附件（D7）：`GET <ATTACHMENT_PATH>/<id>`，只能下载这次任务 `job.attachments` 里的，别的 404。
 * 成功时响应体是文件的原始内容。
 */
export const ATTACHMENT_PATH = "/api/runner/attachments";

/** MCP 工具交给模型时的名字前缀（D5）。 */
export const MCP_TOOL_PREFIX = "mcp__";

/** MCP 工具交给模型的名字最多几个字符。各家模型接口对工具名的限制里最严的是 64 个字符、只能有字母数字 `_` `-`。 */
export const MCP_TOOL_NAME_MAX = 64;

/** `result.content` 最多几个字符（MCP 工具的结果可能很长）。 */
export const RESULT_TEXT_MAX = 100_000;

/** `result.images` 最多几张。 */
export const RESULT_IMAGES_MAX = 4;

/** `result.images` 里每张图片（解码后）的上限，字节。 */
export const RESULT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const clean = (text: string) => text.replace(/[^A-Za-z0-9_-]/g, "_");

/**
 * 连接（MCP）的一个工具交给模型时的名字：`mcp__<连接名>__<工具名>`。两段里字母、数字、`_`、`-` 以外的字符换成 `_`；
 * 整个名字超过 `MCP_TOOL_NAME_MAX` 时截短，末尾换成原名的 8 位哈希（`hash` 由调用方给，server 用 sha256 的前 8 位十六进制），
 * 这样截短后也不会重名。同一个 Bot 能用的工具里，Bot 自己的连接和团队共享的连接同名时，只给它自己的那条（和技能一样）。
 * @param hash 对 `连接名\n工具名` 求的哈希，只在需要截短时用到
 */
export function mcpToolName(connection: string, tool: string, hash: string): string {
  const full = `${MCP_TOOL_PREFIX}${clean(connection)}__${clean(tool)}`;
  if (full.length <= MCP_TOOL_NAME_MAX) return full;
  return `${full.slice(0, MCP_TOOL_NAME_MAX - 9)}_${hash.slice(0, 8)}`;
}

type Check = (value: unknown) => boolean;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str: Check = (v) => typeof v === "string";
// 有内容的字符串：名称、指令、id 这类不能为空的字段。
const filled: Check = (v) => typeof v === "string" && v.trim() !== "";
// 握手里的短字段（机器 id、名称、系统、版本）：有内容、不超过 200 个字符，免得一条握手往库里塞进很长的内容。
const short: Check = (v) => typeof v === "string" && v.trim() !== "" && v.length <= 200;
const bool: Check = (v) => typeof v === "boolean";
const count: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 0;
const any: Check = () => true;
const strings: Check = (v) => Array.isArray(v) && v.every(str);
const record: Check = (v) => isObject(v) && Object.values(v).every(str);
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    isObject(v) && Object.entries(fields).every(([key, check]) => check(v[key]));
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    values.includes(v as string);

// 按 `tag` 字段的值选一种检查。用 `Object.hasOwn` 是为了不把 `constructor`、`toString` 这类继承来的属性当成一种取值。
const tagged =
  (tag: string, kinds: Record<string, Check>): Check =>
  (v) => {
    if (!isObject(v)) return false;
    const kind = v[tag];
    const check = typeof kind === "string" && Object.hasOwn(kinds, kind) ? kinds[kind] : undefined;
    return check !== undefined && check(v);
  };

const jobEvent = tagged("kind", {
  delta: shape({ text: str }),
  text: shape({ text: str }),
  tool_start: shape({ id: str, name: str, args: any }),
  tool_end: shape({ id: str, ok: bool, output: str }),
});

const routineSchedule: Check = (v) =>
  isObject(v) &&
  optional(filled)(v.timezone) &&
  (v.at === undefined ? filled(v.cron) : v.cron === undefined && filled(v.at));
const routineArgs = tagged("action", {
  create: (v) =>
    isObject(v) &&
    (v.schedule === undefined ? v.webhook === true : routineSchedule(v.schedule)) &&
    shape({ name: filled, instruction: filled, webhook: bool })(v),
  list: any,
  update: shape({
    id: filled,
    name: optional(filled),
    instruction: optional(filled),
    schedule: (v) => v === null || optional(routineSchedule)(v),
    webhook: optional(bool),
  }),
  delete: shape({ id: filled }),
});

const owner = oneOf("team", "bot");
const skillArgs = tagged("action", {
  install: shape({ uploadId: filled, owner: optional(owner) }),
  list: any,
  remove: shape({ name: filled, owner: optional(owner) }),
  move: shape({ name: filled, owner: optional(owner), to: owner }),
});

const transport = tagged("kind", {
  http: shape({ url: filled, headers: optional(record) }),
  stdio: shape({ command: filled, args: optional(strings), env: optional(record) }),
});
const named = shape({ name: filled, owner: optional(owner) });
const mcpArgs = tagged("action", {
  add: shape({
    name: filled,
    transport,
    owner: optional(owner),
    secretHints: optional(record),
  }),
  list: any,
  update: shape({
    name: filled,
    owner: optional(owner),
    transport: optional(transport),
    rename: optional(filled),
    secretHints: optional(record),
  }),
  remove: named,
  enable: named,
  disable: named,
  reconnect: named,
  request_secret: shape({
    name: filled,
    owner: optional(owner),
    secret: filled,
    hint: optional(str),
  }),
});

const teamMemoryArgs = tagged("action", {
  read: any,
  append: shape({ text: filled }),
  replace: shape({ old: filled, new: str }),
});

const callArgs: Record<CallTool, Check> = {
  routine: routineArgs,
  skill: skillArgs,
  mcp: mcpArgs,
  mcp_tool: shape({ name: filled, arguments: isObject }),
  team_memory: teamMemoryArgs,
};

const runnerMessage = tagged("type", {
  hello: (v) =>
    shape({
      protocol: count,
      joinKey: optional(str),
      credential: optional(filled),
      machineId: short,
      name: short,
      os: short,
      arch: short,
      version: short,
      host: bool,
      running: (r) => Array.isArray(r) && r.every(str),
      ledger: str,
    })(v) &&
    isObject(v) &&
    // 加入密钥和机器凭证恰好带一个，server 不用猜该按哪一种核对。
    (v.joinKey === undefined) !== (v.credential === undefined),
  event: shape({ jobId: str, seq: count, event: jobEvent }),
  done: shape({
    jobId: str,
    seq: count,
    status: oneOf("succeeded", "failed", "cancelled"),
    error: optional(str),
    ledger: optional(str),
    memory: optional(str),
  }),
  call: (v) =>
    shape({ jobId: str, callId: filled })(v) &&
    isObject(v) &&
    typeof v.tool === "string" &&
    Object.hasOwn(callArgs, v.tool) &&
    callArgs[v.tool as CallTool](v.args),
});

const mcpTool = shape({
  name: str,
  connectionId: str,
  description: str,
  parameters: isObject,
  connection: str,
  tool: str,
});
const jobAttachments: Check = (v) =>
  Array.isArray(v) &&
  v.every(shape({ id: str, messageId: str, name: str, size: count, mime: str }));

const serverMessage = tagged("type", {
  welcome: shape({
    acked: (v) => isObject(v) && Object.values(v).every(count),
    credential: optional(filled),
  }),
  job: shape({
    jobId: str,
    sessionId: str,
    token: str,
    bot: shape({ id: str, name: str, prompt: str }),
    model: shape({ provider: str, id: str, contextWindow: count, input: optional(strings) }),
    thinking: optional(isThinking),
    teamMemory: str,
    botMemory: str,
    skills: (v) => Array.isArray(v) && v.every(shape({ name: str, description: str, owner })),
    mcpTools: (v) => Array.isArray(v) && v.every(mcpTool),
    attachments: jobAttachments,
    prompt: str,
  }),
  steer: shape({ jobId: str, text: str, attachments: optional(jobAttachments) }),
  abort: shape({ jobId: str }),
  ack: shape({ jobId: str }),
  result: (v) =>
    isObject(v) &&
    filled(v.callId) &&
    (v.ok === true
      ? str(v.content) &&
        optional(
          (images) => Array.isArray(images) && images.every(shape({ mime: str, data: str })),
        )(v.images) &&
        optional((tools) => Array.isArray(tools) && tools.every(mcpTool))(v.mcpTools)
      : v.ok === false && str(v.error)),
});

function parse<T>(json: string, check: Check): T | undefined {
  let msg: unknown;
  try {
    msg = JSON.parse(json);
  } catch {
    // 不是 JSON，按格式不对处理
    return undefined;
  }
  return check(msg) ? (msg as T) : undefined;
}

/**
 * 解析 runner 发来的一条消息。内容来自网络，不可信。
 * 不检查 `hello.protocol` 是否等于 `PROTOCOL_VERSION`，由调用方检查并给出拒绝原因。
 * @param text WebSocket 收到的原始文本
 * @returns 字段齐全、类型正确的消息；否则返回 `undefined`
 */
export function parseRunnerMessage(text: string): RunnerMessage | undefined {
  return parse(text, runnerMessage);
}

/**
 * 解析 server 发来的一条消息。
 * @param text WebSocket 收到的原始文本
 * @returns 字段齐全、类型正确的消息；否则返回 `undefined`
 */
export function parseServerMessage(text: string): ServerMessage | undefined {
  return parse(text, serverMessage);
}
