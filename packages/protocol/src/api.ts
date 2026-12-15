/**
 * 网页 ↔ server 的接口约定（v1 的全部）：资源类型、每个 HTTP 接口的请求和响应、`/ws` 上的推送事件。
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
import type { JobStatus } from "./index.ts";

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
export type Run = { id: string; status: RunStatus; startedAt: number; endedAt?: number };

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
  lastRun?: { status: RunStatus; at: number };
};

/**
 * 建在某台机器上的 Bot。`model` 是 `provider/id`，没有时用团队的默认模型。
 * `memory` 是 server 上的 Bot 记忆副本（Markdown），由 Bot 自己在机器上维护，网页只读；`memorySyncedAt` 是最近一次同步的时间。
 */
export type Bot = {
  id: string;
  name: string;
  machineId: string;
  prompt: string;
  model?: string;
  /** 这个 Bot 自己的对话。 */
  chatId: string;
  memory: string;
  memorySyncedAt?: number;
  /** 它在任何一个对话里有正在执行的任务（含例行任务）。 */
  running: boolean;
};

/** 对话：某个 Bot 自己的对话，或成员建的群聊。`lastMessageAt` 是最后一条消息的时间，还没有消息时没有。 */
export type Chat =
  | { id: string; kind: "bot"; botId: string; lastMessageAt?: number }
  | { id: string; kind: "group"; name: string; lastMessageAt?: number };

/** Bot 用的工具（PRD N-5、R-1）。 */
export type ToolName = "bash" | "read" | "write" | "edit" | "routine";

/** 消息里的一段。Bot 的一条回复由文字和工具调用交替组成；成员的消息只有一段文字。 */
export type Part =
  | { kind: "text"; text: string }
  | {
      kind: "tool";
      /** 这次工具调用的 id，同一条消息里不重复。 */
      id: string;
      tool: ToolName;
      /** bash 是命令；read、write、edit 是文件路径；routine 是例行任务的名称。 */
      target: string;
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
    }
  /** 不是 Bot 说的话，是 server 替它说的，例如机器离线时（PRD C-7、R-6）。 */
  | { kind: "notice"; text: string };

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
  fireId?: string;
  author: Author;
  createdAt: number;
  parts: Part[];
  /** Bot 的回复才有：这条回复对应的那次任务。机器离线时的回复没有任务，只有一段 `notice`。 */
  run?: Run;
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

/** `POST /api/bots` 的请求体。`model` 不写就用默认模型。 */
export type CreateBotBody = { machineId: string; name: string; prompt: string; model?: string };

/** `PATCH /api/bots/:id` 的请求体，只写要改的字段。`model` 写 `null` 表示改回用默认模型。 */
export type UpdateBotBody = { name?: string; prompt?: string; model?: string | null };

// ---- 对话、消息、任务 ----

/** `POST /api/chats` 的请求体：建一个群聊。 */
export type CreateChatBody = { name: string };

/**
 * `GET /api/chats/:id/messages` 的查询参数。不写 `before` 取最新的一页；往上翻时把手里最早一条消息的 id 作为 `before`。
 * `limit` 默认 50，最大 200。
 */
export type MessagesQuery = { before?: string; limit?: number };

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
 */
export type SendMessageBody = { text: string };

// ---- 例行任务、团队记忆、设置、模型 ----

/** `PATCH /api/routines/:id` 的请求体：启用或停用。 */
export type UpdateRoutineBody = { enabled: boolean };

/** `POST /api/routines/:id/trigger` 的响应：这次触发的触发标记，对话里这一组消息的 `fireId` 等于它。 */
export type TriggerResult = { fireId: string };

/** 团队记忆（Markdown 全文），`GET` 的响应、`PUT` 的请求体和响应都是它。 */
export type TeamMemory = { text: string };

/** `PATCH /api/settings` 的请求体，只写要改的字段。 */
export type UpdateSettingsBody = { defaultModel?: string; timezone?: string };

/**
 * `POST /api/providers/:id/login` 的请求体。`loginId` 由网页生成（一个随机的 UUID；不经 HTTPS 也不在 localhost 打开时浏览器没有 `crypto.randomUUID`，要用 `crypto.getRandomValues` 拼），之后 `/ws` 上这次接入的事件
 * 和回答都带着它；由网页生成是为了在收到第一条事件之前就知道它。`method` 不写、而 provider 有多种接入方式时，第一步是 `choose`。
 */
export type StartLoginBody = { loginId: string; method?: AuthMethod };

// ---- /ws：server 推给网页的事件，和网页发给 server 的消息 ----

/**
 * server 经 `/ws` 推给网页的一条事件（一条 WebSocket 消息是一个 JSON）。连接用登录的 cookie 鉴权，没登录时握手被拒绝。
 * 除 `login` 以外的事件发给所有在线的网页。事件只管连上之后发生的事：断线重连后，网页要把手里的数据重新取一遍。
 *
 * - `message`：对话里多了一条消息。成员发的、例行任务触发的指令、Bot 的回复（任务开始时，这时 `parts` 为空）、
 *   机器离线时的提示都是它。发消息的人自己也会收到，按 `id` 去重。
 * - `part.delta`：给消息的第 `index` 段追加文字；这一段还不存在时，先建一段空的文字再追加。只用于实时显示。
 * - `part`：消息的第 `index` 段现在是 `part`，这一段已经存在就整段换掉。一段文字写完、工具调用开始
 *   （`state` 是 `running`）、工具调用结束（带结果）时各发一次。
 * - `run`：任务状态变了：结束、失联、失联后恢复。`messageId` 是它对应的那条回复，`botId` 用来更新侧栏里的「执行中」标记。
 * - `machine`：机器上线或下线。
 * - `changed`：某一类数据变了，网页重新取对应的列表。`bots` 含 Bot 记忆副本和 `running`；`machines` 含台账副本；
 *   `routines` 带 `botId`，只需要重新取这个 Bot 的；`memory` 是团队记忆；`providers` 是模型的接入状态。
 * - `login`：接入模型的下一步，只发给发起这次接入的那个登录会话的连接。网页只处理自己发起的 `loginId`。
 */
export type ServerEvent =
  | { type: "message"; message: Message }
  | { type: "part.delta"; chatId: string; messageId: string; index: number; text: string }
  | { type: "part"; chatId: string; messageId: string; index: number; part: Part }
  | { type: "run"; chatId: string; messageId: string; botId: string; run: Run }
  | { type: "machine"; machineId: string; online: boolean; lastSeenAt: number }
  | { type: "changed"; resource: "machines" | "bots" | "chats" | "members" | "settings" }
  | { type: "changed"; resource: "memory" | "providers" }
  | { type: "changed"; resource: "routines"; botId: string }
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
  /** 移除机器，上面的 Bot 连同它们的对话、例行任务一起删除。主机不能移除，409。 */
  "DELETE /api/machines/:id": { response: Ok };

  /** Bot 列表，按新建的先后排。 */
  "GET /api/bots": { response: Bot[] };
  /** 新建 Bot，同时建好它自己的对话。名称和别的 Bot 重复（不区分大小写）时 409；机器不存在时 404。 */
  "POST /api/bots": { body: CreateBotBody; response: Bot };
  /** 编辑 Bot。重名时 409。 */
  "PATCH /api/bots/:id": { body: UpdateBotBody; response: Bot };
  /** 删除 Bot，连同它自己的对话和例行任务；它在群聊里说过的话留着。正在执行的任务先停止。 */
  "DELETE /api/bots/:id": { response: Ok };

  /** 对话列表：每个 Bot 自己的对话和全部群聊。 */
  "GET /api/chats": { response: Chat[] };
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

  /** 读团队记忆。 */
  "GET /api/memory": { response: TeamMemory };
  /** 整份覆盖团队记忆。 */
  "PUT /api/memory": { body: TeamMemory; response: TeamMemory };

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

/** 某个接口成功时的响应体类型，如 `ApiResponse<"GET /api/session">`。 */
export type ApiResponse<K extends keyof Api> = Api[K]["response"];

/** 某个接口的请求体类型；这个接口不带请求体时是 `undefined`。 */
export type ApiBody<K extends keyof Api> = Api[K] extends { body: infer B } ? B : undefined;
