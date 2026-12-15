# minibot v1 PRD（极简版）

| 项 | 内容 |
|---|---|
| 版本 | v1（MVP） |
| 状态 | 草稿，待评审 |
| 日期 | 2026-12-12 |
| 架构图 | [04-v1-mvp-arch.html](../architecture/04-v1-mvp-arch.html) |

## 变更记录

| 日期 | 变更 |
|---|---|
| 2026-12-12 | 去掉审批与容器隔离；模型认证改为每个 Bot 一个独立账号；部署支持 npm 与 Docker；数据库只用 PostgreSQL 16+；核心记忆放 server，工作日志与机器台账放机器本地 |
| 2026-12-12 | 按极简重写：定位改为微小企业的本地机器运维与巡检；不考虑安全；去掉调度器、模型代理、角色权限、审计、kernel 子进程 |
| 2026-12-12 | 一台机器可以有多个 Bot，任务并发执行，不排队；新增机器上的操作日志，所有 Bot 共用，回滚靠 Bot 读日志自己判断，不设计护栏 |
| 2026-12-12 | 不考虑 Bot 误操作：去掉改文件前自动备份、提示词里的巡检只读约束和相关风险项 |
| 2026-12-12 | 仓库从 pnpm workspace（6 个包）改为单个 npm 包；确定依赖与版本，骨架已建好（6.1 节） |
| 2026-12-12 | 定时巡检改为通用的定时任务，并新增 webhook；两者都只能由 Bot 用工具给自己创建，Web 上没有创建表单 |
| 2026-12-12 | 界面改为以 Bot 为核心：每个 Bot 有自己的页面（对话、例行任务、设置）；定时任务和 webhook 合并为 Bot 名下的例行任务，webhook 是它的一种触发方式（对齐 GrokBot 的 routine） |
| 2026-12-12 | 新增主机 Bot：server 启动时自动在本机拉起一个 runner，装好 server 就有一个可以直接对话的普通 Bot，不用先加机器 |
| 2026-12-12 | 去掉 Docker 部署：server 只通过 npm 安装。Bot 要直接操作机器，放进容器反而受限；Docker 只作为获得 PostgreSQL 的一种可选办法 |
| 2026-12-13 | 去掉“内网”这个前提：server 可以在办公室，也可以在云主机上，机器只要能连上 server 和模型接口；PostgreSQL 只在文档里说明如何安装，不提供任何安装命令 |
| 2026-12-13 | 产品名定为 minibot（命令 `minibot`，数据目录 `~/.minibot`）。模型接入直接用 pi：支持 pi 自带目录里的所有 provider 和模型，不再自己设计模型配置；DeepSeek 只是开发调试时用的模型，不是产品默认值 |
| 2026-12-13 | 模型配置只放在 server：登录和凭证直接用 pi 的那一套，机器上的模型请求全部经 server 转发（类似 CPA），机器上没有任何模型凭证。npm 包名定为 `@linghe/minibot` |
| 2026-12-13 | 模型的登录和填 key 提到 P0，在网页里完成（把 pi 登录过程中的提问和通知转到网页上）；终端命令 `minibot auth login` 保留作为备用 |
| 2026-12-13 | 里程碑去掉工期：开发由 AI 完成，里程碑只表示先后顺序和完成标志 |
| 2026-12-13 | 安装方式的说法更正：npm 是官方支持的、最简单的安装方式，不是唯一方式；用户也可以从源码运行，或自己打包成 Docker 镜像 |
| 2026-12-13 | 操作日志改为每个 Bot 一份，放在它自己的目录里；不限制访问，其他 Bot 需要时自己去看。不再把最近的操作日志自动塞给 Bot |
| 2026-12-13 | 去掉给模型兜底的限制：单次任务 30 分钟超时、团队记忆 8 KB 上限、webhook 请求内容 16 KB 截断、“Bot 把时间理解错”的风险项 |
| 2026-12-13 | 仓库改回 pnpm workspace：源码分成 `apps/cli`、`apps/server`、`apps/runner`、`apps/web`、`packages/protocol` 五个包，发布物仍然只有 `@linghe/minibot` 一个；加入 oxlint、oxfmt、knip（6.1 节） |
| 2026-12-13 | 预装 pi、Drizzle、`postgres`、`croner`；web 加路由（react-router）、设计 token 和页面骨架；注释规范（只用中文、模块注释、导出的 JSDoc）写成 `packages/lint-rules` 里的 oxlint 规则；提交规范和反复出现的错误写进 `AGENTS.md` |
| 2026-12-13 | 图标自己画，不用第三方图标库：15 个图标集中在 `apps/web/src/components/icon-glyphs.ts`，`pnpm icons` 生成预览；绘制规范写成技能 `.agents/skills/minibot-icons`（改写自 DeepSeek Harness 的图标规范）；lint 禁止在图标组件以外写 `<svg>` |
| 2026-12-13 | 去掉默认 Bot：机器只是接入的节点，加入时不创建 Bot；Bot 是建在机器上的应用，由成员新建和删除，机器上可以没有 Bot。`@所有机器` 随之去掉。主机 Bot 改为首次安装时建一次的普通 Bot，可以删除 |
| 2026-12-13 | runner 改轻：只用 pi 的底层内核 `pi-agent-core`（循环、插话、停止），工具、会话存盘、上下文压缩自己写；发布成 Bun 编译的单个可执行文件，机器上不用装 Node。server 仍然用 Node 和完整的 pi。模型转发改用 pi 自带的 `streamProxy`，接口从 `/llm` 改为 `/api/stream` |
| 2026-12-13 | 实现 M0 的 runner 和最小 server：Bot 目录改用 id（`bots/<botId>/`，改名后日志不丢）；机器用首次运行时生成的 `machineId` 识别；协议加 `welcome`（重连后告诉 runner 从哪条补发）和 `ack`（收到 `done` 后 runner 才丢缓存）；`hello` 带台账初稿；token 用量改为 server 在 `/api/stream` 里直接统计，`done` 不再带；数据目录可用 `MINIBOT_HOME` 改；临时的开发接口 `/dev/*`（`MINIBOT_DEV=1`）用来下发任务，M1 删除 |
| 2026-12-13 | 对齐 GrokBot、OpenBot、Orca 的对话结构：Bot 自己的对话是一条长对话，没有线程，也没有「新话题」，靠自动压缩撑住；例行任务每次触发仍单独开线程、用全新的上下文；群聊保留线程。新增 **Bot 记忆**：每个 Bot 一份 `bots/<botId>/memory.md`，Bot 自己维护，每次任务放进提示词，有变化时同步到 server |
| 2026-12-13 | 读了 DS Bot、OpenBot、Orca 三家的文档后，对话结构按它们共同的做法定下来：**整个产品不再有线程**。群聊是一条消息流，每个 Bot 在每个群聊里有一段自己的连续上下文，和它自己的对话分开；群聊里仍然必须 @ 才有 Bot 回答，「群聊负责人」排到 P1（C-10）；例行任务每次触发用全新的会话，开头带一份交接，结果发回目标对话（R-5）；重开 Bot 的对话排到 P1（C-11）；Bot 记忆补两条规则：只记事实，不记密钥（K-3）。协议里的线程 id 改叫会话 id，`messages` 表去掉 `thread_id` |
| 2026-12-13 | web 加设计稿：按 DESIGN.md 做出全部 P0 页面的界面（`apps/web/src/views/`）和可爱的 Bot 头像；`/design` 用假数据和模拟的 Bot 执行把它们跑起来，正式页面以后直接用同一套界面。拷入 shadcn/ui 的 button、badge、card、dialog、alert-dialog、input、select、switch、sheet，加了它们的依赖（6.1 节） |
| 2026-12-14 | 用真实模型跑通了模型转发（opencode-go 的 `deepseek-v4.1-flash`），调试模型从 DeepSeek 官方接口改成它。server 转发时自己给上游带会话标识（pi 的 `sessionId`，由 Bot 和会话的 id 算出），不收 runner 传来的：opencode 没有它会拒绝请求，其他上游用它做提示词缓存。`pnpm dev:server` 读仓库根目录的 `.env` |
| 2026-12-14 | 补上 M0 缺的 `routine` 工具：协议加 `call` / `result`，runner 加 `routine.ts` 和 `calls.ts`，`hub.ts` 把调用交给外面传进来的处理函数（`createHub` 的回调改成一个选项对象）。断线重连后重发、server 按调用 id 去重、60 秒超时。例行任务的存储和调度还没做。以 MIT 许可证开源，仓库在 GitHub `aiShuiJiaoDeXioShou/minibot` |
| 2026-12-14 | server 接上 PostgreSQL：启动时检查连接和版本、自动迁移，10 张表（新增 `sessions`），加入密钥存进 `settings` 表。实现账号接口（首个账号、登录登出、邀请注册、成员列表），`/api/*` 默认要登录，出错的响应统一为状态码加 `{ error }`。`packages/protocol/src/api.ts` 定下 v1 全部网页接口和 `/ws` 事件的类型。机器是否在线不落库。测试读根目录的 `.env`，需要数据库的测试各自建临时库 |
| 2026-12-14 | 发布与安装：`pnpm build:runner` 用 Bun 把 runner 编译成可执行文件 `minibot-runner`（Linux x64、arm64 和 macOS arm64）；`--install-service` 把 server 或 runner 注册成 systemd 的系统服务，共用的代码放在新包 `packages/service`；`minibot auth login / logout` 转给 pi，凭证存在 minibot 自己的数据目录。可执行文件在 macOS 上用真实模型跑通，Linux 和 systemd 上没有实测 |
| 2026-12-14 | server 实现机器、Bot、对话列表、团队记忆、设置的接口；机器上线下线、台账和 Bot 记忆副本落库；建好推给网页的 `/ws`（登录的 cookie 鉴权，登出时断开）；首次初始化时自动建主机 Bot；新环境变量 `MINIBOT_URL`。主机换机器 id 时新的接替旧的；移除在线的机器会让它的 runner 退出 |
| 2026-12-14 | 网页接上接口：类型全部改用 `@minibot/protocol/api`，`lib/api.ts` 按接口的键带类型，加了查询层和 `/ws` 客户端（断线重连后把数据重新取一遍）；新地址 `/setup`、`/login`、`/invite/:token`、`/bots/:id/routines`、`/bots/:id/settings`；侧栏底部加了「退出登录」；修复 runner 被 server 拒绝后装成服务会不停重启的问题（改用专门的退出码） |
| 2026-12-15 | server 实现模型接入：列出 pi 的 provider 和各自是否已接入，把 pi 的登录过程经 `/ws` 转到发起接入的那个登录会话的网页上，退出；默认模型和 Bot 的模型只能选已接入的 provider 的模型；主机 runner 不再继承数据库地址、模型凭证和 `--env-file`。API key 的接入用真实的 key 走通，账号登录只验证到去浏览器授权那一步 |
| 2026-12-15 | server 实现消息和任务：成员发消息唤醒 Bot、解析 @、插话、离线和没有模型时的提示、下发任务、回复流式推给网页并落库、停止、失联、server 重启后的收拾（`runs.ts`、`prompt.ts`、`api/messages.ts`）。用真实模型经 HTTP 接口和 `/ws` 走通了 Bot 的对话、追问、插话、停止、群聊里 @ 两个 Bot 并互相读到对方的回复、离线提示、重启。删掉 M0 临时的开发接口 `/dev/*` |
| 2026-12-15 | server 实现例行任务（`routines.ts`、`api/routines.ts`）：`routine` 工具的四个动作、定时（croner）、webhook 入口 `/hook/:token`、三种触发走同一段代码、每次触发用新会话并带上一次的结果、四个接口。用真实模型走通了：Bot 自己建每分钟的例行任务并连续触发、webhook 被 curl 调用、改名后定时和 webhook 都还在、群聊里叫上另一个 Bot、机器离线时触发、重启 server 后定时接着走。网页联调时发现的一批问题也修了（Bot 名称校验、provider 列表筛选等）。runner 被结束时先停掉执行中的任务 |
| 2026-12-15 | 网页接上对话、群聊和例行任务页：消息分页、发送和停止，`/ws` 的消息、流式增量和任务状态改进缓存（增量按帧合并）；Bot 页的例行任务可以启用停用、删除、立即触发并跳到目标对话。对话和群聊在浏览器里用真实模型走通 |
| 2026-12-15 | 新增 `README.md`、`docs/deploy.md`（照着它从一个全新克隆走通过）和 `apps/cli/README.md`。写文档时查出并修掉的问题：`--install-service` 不带 `MINIBOT_URL`；`/ws/runner` 没有心跳，经反向代理时空闲的 runner 会被反复断开；加入密钥出现在 server 的启动日志和主机 runner 的进程参数里；server 不能只监听本机（新环境变量 `HOST`）；端口被占用时没有明确的提示；命令行的用法提示不全。另外修了读模型接入状态时偶尔读到旧状态的问题（pi 的后台刷新会顶掉我们的刷新） |
| 2026-12-15 | 整体联调：在浏览器里用真实模型走通第 3 节的 8 个场景和全部页面，并用构建产物跑了一遍。修掉 5 个问题：同一个文件上并行的几次 `edit` 互相覆盖（runner，会丢改动）；加粗里带 `*` 或行内代码时不显示成加粗；窄屏下机器页整页横向滚动；Bot 按 id 修改或删除例行任务时对话里写成「已保存」；一处提示缺句号 |
| 2026-12-15 | 补上四样管理功能（A-3、A-4、A-5，以及 C-1 和 D-5 里新增的部分）：修改密码、用重置链接找回密码（新命令 `minibot reset-password`，新表 `password_resets`）、移除成员、删除群聊、在网页上更换加入密钥。在浏览器里对着真实 server 走通 |
| 2026-12-15 | 联调后的界面细节：Bot 改例行任务后对话里写明已创建、已修改或已删除哪一条（工具调用的 `Part` 加可选字段 `routine`）；定时的例行任务卡片显示时钟图标；退出 provider 前先确认并写明后果；名称拼进中文句子时的空格规则；Markdown 列表的续行和一层嵌套；默认时区改成可以筛选的选择框。补做了三项验证，都通过：工具输出超过 4 KB 的截断、改默认时区后例行任务跟着变、停止按钮 |
| 2026-12-15 | 发布 0.1.0：npm 包名从 `@linghe/minibot` 改为 `@linghe28322/minibot`（npm 上 `linghe` 这个名字已经被别人占用）；runner 的可执行文件放在 GitHub 的发布页上（第 9 节问题 4 就此定下），网页上加机器的命令改成从那里下载；例行任务卡片用上链接和暂停两个图标。npm 包 `@linghe28322/minibot@0.1.0` 已发布（npm 要求账号开启两步验证才能发布）；从 npm 安装后起 server 验证过 |

## 1. 定位与目标

给微小企业用的机器运维助手：每台机器装一个 runner，上面可以有多个 Bot；server 那台机器自带一个主机 Bot，装好就能用。团队在网页上直接找某个 Bot 对话，或者在群聊里 @ 多个 Bot，让它们在各自的机器上自查、排障、改配置。Bot 还能给自己建例行任务，到点或被外部系统通过 webhook 调用时自己醒来干活。

**前提**：所有成员都被信任。v1 不做安全隔离、权限控制和操作护栏。

**网络**：server 可以放在办公室的一台机器上，也可以放在云主机上。每台机器只需要能主动连上 server，所以机器可以分布在不同的网络里（办公室、家里、云上）；模型接口只有 server 需要访问。

### v1 成功标准

1. 按文档 15 分钟内完成部署（server + PostgreSQL），并在主机 Bot 的对话里得到第一次回复。
2. 在一台新机器上执行一条命令，它就出现在机器列表里；在上面新建一个 Bot，就可以直接对话。
3. 种子团队让 Bot 建的例行任务（例如每日巡检）连续两周按时触发并完成；至少有一个外部系统通过 webhook 唤醒过 Bot。
4. 种子团队每周都有真实的运维任务交给 Bot，任务成功率（用户未点"失败/重做"）≥ 60%。

## 2. 核心概念

| 概念 | 说明 |
|---|---|
| 机器 | 接入 minibot 的一个节点：装了 runner 的一台电脑或服务器。机器本身不带 Bot，上面可以有任意多个 Bot，也可以一个都没有 |
| Bot | 建在某一台机器上的应用：一个助手，有自己的名字和职责说明，可以单独选用模型。由成员新建和删除，**一台机器可以有多个 Bot** |
| 主机 Bot | 首次安装时自动建在 server 那台机器上的一个 Bot，只建这一次，为的是装好就能对话。server 启动时会自动在本机拉起一个 runner，所以不用先加机器。它就是一个普通 Bot，没有额外能力，可以改名、删除 |
| 任务 | Bot 被唤醒后的一次执行。唤醒方式有三种：成员给它发消息或 @ 它、它的例行任务到点、它的例行任务的 webhook 被调用。任务之间并发执行，不排队 |
| 对话 | 两种：每个 Bot 自己的对话（全团队可见，在里面发消息不用 @，是一条连续的长对话）；群聊（多个 Bot 一起，用 @ 指定谁来做，是一条消息流）。两种都没有线程。每个 Bot 在它参与的每个对话里各有一段连续的上下文，互不相通 |
| 例行任务 | Bot 名下的自动任务：一段指令，加上何时运行（定时、webhook，或两者都有）。**只能由 Bot 在对话里创建和修改** |
| 团队记忆 | 一份存在 server 的 Markdown，所有 Bot 都会读到（团队约定、巡检标准、联系人等） |
| Bot 记忆 | **每个 Bot 一份**，在机器本地它自己的目录里：`~/.minibot/bots/<botId>/memory.md`。记这个 Bot 自己工作中需要长期记住的东西（成员的偏好、它负责的事的约定和做法、上次处理到哪），由 Bot 自己用 `write`、`edit` 维护。和团队记忆、台账分开：全团队都要知道的写团队记忆，这台机器是什么样写台账 |
| 机器台账 | 机器本地的 `~/.minibot/ledger.md`：这台机器现在是什么样（装了什么、配置在哪）。这台机器上的所有 Bot 共用 |
| 操作日志 | **每个 Bot 一份**，在机器本地它自己的目录里：`~/.minibot/bots/<botId>/oplog.jsonl`（目录用 Bot 的 id，改名后不变；`bot.json` 里记着名称），记录这个 Bot 执行过的每条命令、改过的每个文件，由 runner 自动记录。不限制访问：同一台机器上的其他 Bot 需要时可以自己去看 |
| 工作日志 | 每个 Bot 的会话文件，在它自己的目录里（`~/.minibot/bots/<botId>/sessions/`），含每次工具调用的完整输入和输出。同样不限制访问 |

## 3. 核心场景

1. **排障**：小王打开 file-server 的页面，在对话里写「磁盘为什么满了」。Bot 查看磁盘占用，回报是哪个目录、哪些文件，并给出清理建议。
2. **同一台机器上的多个 Bot**：file-server 这台机器上有两个 Bot，一个叫 file-server 管日常，一个叫「备份助手」专管备份脚本。两个 Bot 可以同时干活。
3. **回滚**：备份助手改了 nginx 配置后网站打不开。小王在 file-server 的对话里写「把备份助手刚才对 nginx 的改动恢复回去」。file-server 这个 Bot 去看备份助手的操作日志，找到那几次改动，从它的工作日志里取回改动前的内容并恢复。
4. **让 Bot 自己建例行任务**：小王在群聊 `#巡检` 写「@file-server 以后每个工作日 9 点在这里发起一次巡检，叫上 db-01 和 web-01，查磁盘、内存、关键服务和昨晚的备份」。Bot 建好例行任务，并回复下次触发时间。之后每个工作日 9:00，群聊里自动出现一条 @file-server @db-01 @web-01 的消息，被 @ 的 Bot 各自在群聊里回报，这一次触发的消息归成一组，机器离线的被标记为离线。这条例行任务可以在 file-server 的页面里看到。
5. **跨机器排查**：在群聊里写「@web-01 看看 db-01 上面报的连接数告警是不是你这边引起的」。web-01 的 Bot 能读到群聊里 db-01 刚才的回报。
6. **加机器**：在新机器上执行一条命令，它出现在机器列表里，自动生成台账初稿。这时上面还没有 Bot，在机器页给它新建一个，就能对话。
7. **Webhook 唤醒**：小王在 db-01 的对话里写「给我一个链接，监控系统告警时调用它，你来排查」。Bot 建好一条用 webhook 触发的例行任务，把链接发出来；这个链接之后也能在 db-01 页面的例行任务里复制。小王把链接填进监控系统的告警通知。之后每次告警，db-01 的对话里自动出现一条带告警内容的消息，它排查并回复。
8. **装好就能用**：管理员装好 server，打开网页，创建账号、选好模型并填好 API key 后，直接进入主机 Bot 的对话，问它「这台机器现在什么情况」就能得到回复。之后再按需把其他机器加进来。

## 4. 功能需求

**P0** = v1 必须有；**P1** = 有余力再做。

### 4.1 部署

| ID | 需求 | 优先级 |
|---|---|---|
| D-1 | 用户自行安装 PostgreSQL 16+，然后 `npm i -g @linghe28322/minibot && DATABASE_URL=postgres://… minibot server`；`--install-service` 注册为系统服务。模型在首次访问时在网页里配（D-4）。server 不在浏览器访问它所用的地址上时（例如机器要经另一个地址连它），用环境变量 `MINIBOT_URL` 写明它对外的地址，加机器的命令和 webhook 链接都用它；没设时按请求推断（认反向代理带来的 `X-Forwarded-Proto`、`X-Forwarded-Host`）。环境变量 `HOST` 可以让 server 只监听一个地址（放在反向代理后面时设成 `127.0.0.1`）。npm 包已于 2026-12-15 发布（0.1.0）；也可以从源码构建后运行，步骤见 `docs/deploy.md` | P0 |
| D-2 | 部署文档说明如何安装 PostgreSQL 16+ 并建库；产品本身不提供安装数据库的命令 | P0 |
| D-3 | server 启动时检查数据库连接与版本，失败时给出明确错误和安装指引；自动执行迁移 | P0 |
| D-4 | 首次访问：创建第一个账号；在网页里接入一个模型（选 provider，填 API key 或用账号登录，见 M-5）并选为默认模型；完成后直接进入主机 Bot 的对话。server 上已经有可用的模型时，跳过接入这一步，只选默认模型 | P0 |
| D-5 | 加机器：下载对应平台的 runner 可执行文件 `minibot-runner`（单个文件，机器上不用装 Node），执行 `minibot-runner --server URL --key 加入密钥 --install-service`。加入密钥全团队共用一把，在 Web 上查看。已经装了 Node 的机器也可以用 `npm i -g @linghe28322/minibot && minibot runner …`，两种方式跑的是同一份代码。加入密钥也可以用环境变量 `MINIBOT_JOIN_KEY` 给，不出现在命令行里。`--install-service` 装成 systemd 的系统级服务，要 root 权限；服务以执行 `sudo` 的那个用户运行（`--service-user` 可以改），环境变量写在只有 root 能读的 `/etc/minibot/<服务名>.env`。**现状：runner 的可执行文件放在 GitHub 的发布页上**（`https://github.com/aiShuiJiaoDeXioShou/minibot/releases`，Linux x64、Linux arm64、macOS arm64 各一个），网页上「加一台机器」弹窗里的第一条命令会按机器的系统和架构下载对应的文件；第二条命令是用 npm 安装后运行。加入密钥可以在设置页更换：已经连着的机器不受影响，但它们下次重新连接时必须用新密钥，否则被拒绝且不再自动重连，所以更换后要到每台机器上换上新的（主机不用管）；用环境变量 `MINIBOT_JOIN_KEY` 指定了密钥时不能在网页上更换 | P0 |
| D-6 | 运行要求：server 需要 Node 22.19+；runner 可执行文件自带运行时，不需要 Node，v1 提供 Linux x64 和 arm64 两个版本，支持注册为 systemd 服务 | P0 |
| D-7 | runner 的 macOS、Windows 可执行文件和服务注册 | P1 |
| D-9 | 官方支持的安装方式：server 用 npm（D-1），runner 用可执行文件或 npm（D-5）。用户也可以从源码运行（克隆仓库、`pnpm install`、`pnpm build`），或者自己打包成 Docker 镜像；官方不提供镜像和 compose 文件。自己用容器跑时要知道：容器里的 Bot 只能操作容器内部 | P0 |
| D-8 | 主机：`minibot server` 启动后自动在本机拉起一个 runner（子进程，用 Node 运行，和其他机器上的 runner 是同一份代码，退出时自动重启），以 server 的系统用户运行，用户不需要执行加机器的命令。这台机器在机器列表里默认叫「主机」，可以改名。首次访问完成初始化时，自动在它上面建一个叫「主机」的 Bot，只建这一次；它是普通 Bot，可以改名、删除。主机 Bot 在建好第一个账号时就建（主机 runner 当时还没连上的话，等它连上时建）；「主机」这个名字已经被占时叫「主机 2」。主机的数据目录被清掉后主机 runner 会换一个机器 id：新的接替旧的，原来主机上的 Bot 和成员改过的机器名都带到新的这台上，旧的那一行删掉 | P0 |

### 4.2 账号

| ID | 需求 | 优先级 |
|---|---|---|
| A-1 | 邮箱 + 密码登录；邀请链接注册 | P0 |
| A-2 | 所有成员权限相同，都可以管理机器、Bot 和团队记忆；例行任务只能查看、停用、删除、立即触发 | P0 |
| A-3 | 修改密码：成员在设置页改自己的密码，要填现在的密码。改完后他在别处的登录全部失效，当前这个保留 | P0 |
| A-4 | 找回密码：产品不发邮件。任何成员都可以在成员列表里给别的成员生成一条重置链接（一次性，24 小时有效，再生成一条时旧的作废），自己转交；谁都登不上时，在 server 那台机器上执行 `minibot reset-password <邮箱>` 得到同样的链接。重置后这个成员原有的登录全部失效 | P0 |
| A-5 | 移除成员：任何成员都可以移除别的成员，不能移除自己。被移除的人立即被登出，他生成的、还没用过的邀请链接和重置链接一起作废；他在对话里说过的话保留，显示成「已离开的成员」 | P0 |

### 4.3 对话

| ID | 需求 | 优先级 |
|---|---|---|
| C-1 | 两种对话。**Bot 的对话**：每个 Bot 自带一个，全团队可见，在里面发的消息都是给它的，不用 @。**群聊**：成员自己建，里面可以 @ 任意 Bot，没有 @ 任何 Bot 的消息不触发任务。两种对话都是一条按时间排列的消息流，没有线程，没有会话列表，也没有「新话题」按钮（DS Bot、OpenBot、Orca 都是这样）。Bot 被拉进群聊后，它自己的对话照常保留。群聊可以由任何成员删除，连同里面的全部消息和发到这个群聊的例行任务，删除前先停掉正在里面执行的任务；Bot 自己的对话不能删，它跟着 Bot 走 | P0 |
| C-2 | 在 Bot 的对话里发消息，或在任何对话里 `@Bot名`，触发该 Bot 在它的机器上执行任务，在这个对话里回复；可同时 @ 多个 Bot，各自回复。群聊里按现有的 Bot 名匹配 `@`，不区分大小写，一个名字是另一个的开头时取长的；`@` 后面不是 Bot 名的不算。消息 1～20000 个字符 | P0 |
| C-3 | 流式显示：文字、工具调用（命令与结果，结果折叠，超过 4 KB 截断） | P0 |
| C-4 | 任务立即开始，不排队。Bot 正在执行这个对话里的任务时，再在这里给它发消息或 @ 它，算插话；它在别的对话里有任务，或者正在跑例行任务时，这里的任务照样并发执行 | P0 |
| C-5 | 停止按钮，任何成员可点 | P0 |
| C-6 | 上下文按「Bot + 对话」保留：Bot 在自己的对话里有一段，在它被 @ 过的每个群聊里各有一段，互不相通，都一直保留，过长时自动压缩。Bot 被唤醒时，除了这次的消息，还会读到这个对话里它上次发言之后的新消息（其他成员的话、其他 Bot 的回复、例行任务的结果）。跨对话要记住的东西靠 Bot 记忆（K-3），它在每个对话里都会带上。具体做法：提示词分【背景】和【这次的消息】两块，背景里每条标明是谁、什么时候说的，并写明不是交给它的任务；其他 Bot 的回复只取文字，不带工具调用的输出。Bot 在一段上下文里第一次被唤醒时带最近 20 条消息，之后最多带 50 条新消息，背景里每条最多 2000 个字符 | P0 |
| C-7 | @ 一个机器离线的 Bot：立即在对话里回复"机器离线"（「机器离线，未执行。最后在线：…」）。没有可用的模型（没选、选的模型已经没有了、它的 provider 已经退出）时同样以这个 Bot 的名义说明原因和去哪里设置，不产生任务 | P0 |
| C-8 | 任务状态：执行中 / 完成 / 失败 / 已停止。任务失败时，原因作为一段系统提示接在回复的最后 | P0 |
| C-9 | 附件上传、私有群聊 | P1 |
| C-10 | 群聊负责人：给群聊指定一个 Bot，没有 @ 任何 Bot 的消息由它回答或转给合适的 Bot（DS Bot 的群管理员、OpenBot 的频道负责人） | P1 |
| C-11 | 重开 Bot 的对话：在对话的菜单里「开始新的一段」，Bot 空闲时才能用。Bot 在这个对话里的上下文清空，Bot 记忆、职责说明、例行任务都保留；之前的消息还在，仍然可以往上翻（DS Bot 的 `/new-part`、Orca 的 `new-chat`）。v1 不提供，成员不能手动清空上下文 | P1 |

### 4.4 机器与 Bot

| ID | 需求 | 优先级 |
|---|---|---|
| N-1 | 机器列表：名称、在线状态、系统、runner 版本、上面的 Bot、正在执行的任务、最近一次任务的时间和状态；可改名、移除（主机不能移除）。移除一台在线的机器时，server 先断开它并让 runner 退出（原因写在 runner 的日志里），它上面执行中的任务标成失败；之后有人在那台机器上重新启动 runner，它作为一台没有 Bot 的新机器重新加入 | P0 |
| N-2 | 机器加入时不创建 Bot。一台机器上可以没有 Bot；这时它只出现在机器页里，侧栏里没有它 | P0 |
| N-3 | Bot 由成员在机器页新建：选一台机器，填名称（全团队唯一）、职责说明（提示词）、选用的模型。新建时自动生成它自己的对话。任何 Bot 都可以编辑、删除，包括主机 Bot。名称 1～40 个字符，不区分大小写全团队唯一，不能有 `@` 和换行；职责说明最多 20000 个字符 | P0 |
| N-4 | 每个 Bot 可以单独选用模型（从 server 上可用的模型里选）；不选就用默认模型 | P0 |
| N-5 | 工具 `bash`、`read`、`write`、`edit` 全部开启，以 runner 的系统用户身份直接操作本机；另有 `routine` 工具（4.6 节） | P0 |
| N-7 | 把一个 Bot 复制到其他机器 | P1 |
| N-8 | 浏览器工具、团队共享技能（SKILL.md）。runner 不带完整的 pi，这两项要自己实现，不能直接用 pi 现成的 MCP 和技能加载 | P1 |
| N-9 | 在 Web 上查看每个 Bot 每天的 token 用量（数据来自 M-4） | P1 |

### 4.5 台账与操作日志

| ID | 需求 | 优先级 |
|---|---|---|
| L-1 | 机器台账 `~/.minibot/ledger.md`：runner 首次启动时生成初稿（系统、CPU / 内存 / 磁盘、常用命令是否安装）；每次任务都提供给 Bot；Bot 安装软件或改配置后更新它 | P0 |
| L-2 | 操作日志：每个 Bot 一份，`~/.minibot/bots/<botId>/oplog.jsonl`。runner 自动追加这个 Bot 的每次 `bash` 命令、`write`、`edit`，带时间、会话 id、命令或文件路径、是否成功。不依赖 Bot 自己记 | P0 |
| L-3 | 不限制访问：Bot 以同一个系统用户运行，能读到本机其他 Bot 的目录。每次任务只告诉 Bot 自己的目录在哪、其他 Bot 的目录在哪；要不要看、看谁的、看多少，由 Bot 自己决定 | P0 |
| L-4 | 任务结束时如果台账有变化，同步一份到 server，Web 上可查看（机器离线时也能看） | P0 |
| L-5 | Web 上查看操作日志和完整工作日志；Web 上编辑台账 | P1 |

### 4.6 例行任务（定时与 Webhook）

对齐 GrokBot 的 routine：一条例行任务属于一个 Bot，由一段指令和触发方式组成。触发方式有定时和 webhook 两种，可以只有一种，也可以都有。例行任务**只能由 Bot 创建和修改**：成员在对话里告诉 Bot 想要什么，Bot 用工具建好。触发时在目标对话里发一条消息唤醒这个 Bot，Bot 的回复也发在那里；和成员给它发消息的区别只有一处：每次触发用全新的会话（R-5）。

| ID | 需求 | 优先级 |
|---|---|---|
| R-1 | Bot 有 `routine` 工具，可以创建、查看、修改、删除**自己名下**的例行任务。Web 上没有创建和编辑表单。同一个 Bot 名下的例行任务不能重名（不区分大小写），重名时工具报错并给出已有那条的 id，这样模型重试也不会建出两条一样的。工具返回的内容里有 id、触发方式、下次触发时间（写明时区）、webhook 的完整链接 | P0 |
| R-2 | 例行任务包含：名称、指令（触发时要做什么）、触发方式、发到哪个对话。默认发到这个 Bot 自己的对话；在群聊里创建的，默认发到那个群聊 | P0 |
| R-3 | 定时触发：cron + 时区，或一次性的具体时间。不写时区就用团队默认时区。一次性的触发后自动删除。server 停着的时候错过的触发不补，启动后从现在往后算下一次；时间已经过了的一次性例行任务在启动时停用但保留。团队默认时区改了之后，没写时区的例行任务跟着变 | P0 |
| R-4 | Webhook 触发：server 生成带随机串的链接 `<server 地址>/hook/<随机串>`。任何能访问 server 的系统用 POST 或 GET 请求它就触发；请求带来的正文和查询参数原样附在消息里交给 Bot。请求立即返回 202，不等 Bot 做完。随机串不存在返回 404；例行任务被停用时返回 409，不触发；正文超过 256 KB 返回 413，不截断；HEAD 请求（链接预览、探活）返回 405，不触发。交给 Bot 时指令在前，请求带来的内容在后，并写明那是数据、不是给它的指令；只在指令里找 `@`，正文里碰巧写了 `@Bot名` 不会唤醒别的 Bot。链接里的 server 地址：设了 `MINIBOT_URL` 就用它，没设时用最近一次登录过的网页请求推断出的地址（成员用 localhost 打开网页时，Bot 给出的链接就只有本机能用） | P0 |
| R-5 | 触发时 server 在目标对话里发出一条带「例行任务」标记的消息（内容是指令），并唤醒该 Bot。**每次触发用全新的会话**，不接着 Bot 在这个对话里的上下文，这样不会被越来越长的历史拖贵（OpenBot 的做法）。会话开头由 server 带一份交接：目标对话里最近的 20 条消息，加上这条例行任务上一次运行的结果；其他要延续的内容靠 Bot 记忆。Bot 的回复发在目标对话里；之后它在这个对话里被唤醒时，按 C-6 会读到这次的结果。发到群聊的消息里如果 @ 了其他 Bot，它们和被成员 @ 时一样，用各自在这个群聊里的上下文回复。同一次触发产生的消息（触发消息和各个 Bot 的回复）记着同一个触发标记，在对话里显示成一组。上一次还没跑完时又触发了：不排队也不跳过，照样开始新的一次，交接里写明上一次还没做完；「上次结果」只跟最近的一次 | P0 |
| R-6 | 触发时机器离线：在对话里回复"机器离线"，不补跑 | P0 |
| R-7 | 例行任务显示在它所属 Bot 的页面里（4.8 节）：名称、指令、触发方式、webhook 链接（可复制）、下次触发时间、上次触发时间与结果、累计触发次数。成员可以停用、启用、删除、立即触发一次；不能新建和编辑 | P0 |
| R-8 | webhook 调用方带 `session` 参数时，参数相同的多次触发接着同一个会话，Bot 保留上下文（例如同一条告警的触发和恢复） | P1 |
| R-9 | webhook 请求等 Bot 做完再返回处理结果 | P1 |

### 4.7 记忆

| ID | 需求 | 优先级 |
|---|---|---|
| K-1 | 一份团队记忆（Markdown），在 Web 上编辑，提供给所有 Bot | P0 |
| K-2 | Bot 可以用 `remember` 工具向团队记忆追加一条 | P1 |
| K-3 | Bot 记忆：每个 Bot 一份 `~/.minibot/bots/<botId>/memory.md`，每次任务都放进它的提示词；提示词里告诉它什么值得记、记在这里，由它自己用 `write`、`edit` 维护，不另设工具。提示词里有两条规则：只记事实和约定，不记工作流水（做过什么在工作日志里）；不记密码、密钥。Bot 在自己的对话、群聊和例行任务里用的是同一份。任务结束时如果有变化，同步一份到 server，在 Bot 页的设置标签里查看（机器离线时也能看）。不限制大小 | P0 |
| K-4 | 在 Web 上编辑 Bot 记忆（要经 server 下发到机器） | P1 |

### 4.8 页面结构（以 Bot 为核心）

| ID | 需求 | 优先级 |
|---|---|---|
| P-1 | 侧栏的主体是 **Bot 列表**，每个 Bot 显示所在机器和在线状态，正在执行任务的有标记；其下是群聊列表；底部是机器、团队记忆、设置 | P0 |
| P-2 | **Bot 页**是主界面，三个标签：对话（这个 Bot 自己的对话）、例行任务（它名下的定时与 webhook）、设置（名称、职责说明、选用的模型、所在机器、Bot 记忆） | P0 |
| P-3 | **机器页**：机器列表、每台机器的台账、上面的 Bot、在这台机器上新建 Bot、加机器的命令 | P0 |
| P-4 | 没有全局的例行任务列表，例行任务只在所属 Bot 的页面里查看和管理 | P0 |

### 4.9 模型（只在 server 配置，机器经 server 转发）

| ID | 需求 | 优先级 |
|---|---|---|
| M-1 | 模型的登录和凭证只在 server 上，直接用 pi 的那一套，支持账号登录（订阅）和 API key；pi 支持的环境变量和 `models.json`（自定义接口、自建网关、本地模型）同样有效。凭证存在 server 机器的 `~/.minibot/pi`，不与这台机器上已有的 pi 配置混用。一个 provider 算「已接入」有三种来源：网页或 `minibot auth` 登录存下的凭证、server 那台机器环境变量里的 key、`models.json` 里自定义的 provider；存下的凭证优先于环境变量 | P0 |
| M-2 | 模型转发：机器上的 Bot 需要调用模型时，runner 把请求发给 server，server 用 pi 调用上游模型，把流式结果转回 runner。机器上没有任何模型凭证，也不需要能访问模型接口 | P0 |
| M-3 | pi 支持的 provider 和模型都能用。Web 的设置里从 server 上已经配好凭证的模型里选默认模型；每个 Bot 可以单独选（N-4）。默认模型和 Bot 的模型都只能选已接入的 provider 的模型 | P0 |
| M-4 | 每个 Bot 是转发处的一个独立账号：请求带上 Bot 的标识，server 按 Bot 记录每次请求的 token 用量 | P0 |
| M-5 | **在网页里接入模型**：设置页列出 pi 支持的 provider 和各自是否已接入，可以接入、退出。接入时选 API key 或账号登录，server 调用 pi 的登录流程，把过程中的提问和通知显示在网页上：输入框（文本、密钥）、选项、要打开的授权链接、设备码。任何成员都可以操作。规则：一次接入 15 分钟没走完就以超时结束；同一个 provider 同时发起两次时，新的取代旧的；发起接入的那个登录会话的网页全部断开（关网页、断网、登出）时这次接入结束，要重新发起。API key 存下之前没法验证是否有效（pi 没有提供办法），填错的 key 要到 Bot 第一次调用模型时才会报错。退出只删 server 上存的凭证：靠环境变量或 `models.json` 接入的不能在网页里退出，会说明要改哪里；退出时默认模型是它的模型就清空，选了它的模型的 Bot 不改，重新接入后照旧能用。只能靠环境变量或云厂商凭证文件接入的 provider（如 Amazon Bedrock）不能在网页里接入。登录过程中的提示文字是 pi 的英文原文 | P0 |
| M-6 | 授权后跳回 `localhost` 的账号登录：浏览器和 server 不在同一台机器时跳转到不了 server，网页提示把跳转后的地址粘贴回来完成登录（pi 本身支持这种方式）。用设备码登录的 provider 不需要这一步 | P0 |
| M-7 | 终端命令 `minibot auth login <provider>` / `minibot auth logout <provider>`，等同于 pi 的 `pi auth`，作为网页登录的备用 | P0 |

## 5. 设计取舍

为了极简，下面这些 v1 明确不做：

| 不做 | 后果 |
|---|---|
| 官方的 Docker 镜像 | 官方只提供 npm 包，不提供镜像和 compose 文件；用户可以从源码运行或自己打包镜像。放进容器后 Bot 只能看到容器内部，所以不作为官方推荐的方式 |
| 审批、容器或沙箱隔离 | Bot 以 runner 用户的全部权限直接操作机器 |
| 排队与并发控制 | 同一台机器上的多个任务同时执行，可能改到同一个文件。每个 Bot 的操作都有日志，其他 Bot 需要时可以自己去看，出问题由 Bot 读日志回滚 |
| 角色与权限 | 任何成员都能让任何 Bot 执行任何操作 |
| 防篡改的审计 | 完整记录只在机器本地；server 只存对话里显示的内容 |
| 调度器（标签、容量、换机器重试） | Bot 固定在它的机器上；机器离线就不执行 |
| 人工创建和编辑例行任务 | 只能在对话里让 Bot 创建和修改；Bot 页里只能查看、停用、删除、立即触发 |
| webhook 的签名校验与限流 | 链接本身就是凭证，拿到链接的系统都能唤醒这个 Bot；每次调用都会开始一个任务 |
| 每个 Bot 单独的模型凭证 | 凭证是 server 上全团队共用的，一个 provider 只有一份；Bot 只能选用哪个模型，不能各用各的 key |
| 机器直连模型 | 所有模型请求都经过 server；server 连不上模型接口时，所有 Bot 都无法工作 |
| 内置 HTTPS | server 只提供 HTTP。放在公网上时，登录密码、加入密钥和模型 key 都是明文传输；部署文档给出用反向代理加 HTTPS 的示例，由用户自己配 |
| server 多副本、多组织、IM 集成、OIDC、桌面 App、计费 | — |

## 6. 技术实现

### 6.1 组件

| 组件 | 形态 | 主要依赖 |
|---|---|---|
| 发布物 | 两样：npm 包 `@linghe28322/minibot`（命令 `minibot`，子命令 `server` / `runner` / `auth` / `reset-password`；0.1.0 已发布到 npm）；各平台的 runner 可执行文件 `minibot-runner`（`bun build --compile` 编译） | — |
| `server` | Node 22.19+ | Hono 5 + `@hono/node-server`、`ws`、Drizzle ORM + `postgres`、`croner`；模型转发用 `@earendil-works/pi-coding-agent` 里的 `ModelRuntime` |
| `web` | 静态文件，打进 npm 包由 server 托管 | React 19、Vite 8、TanStack Query、react-router、Tailwind 4；shadcn/ui 组件用到时再逐个拷入（带来 `radix-ui`、`class-variance-authority`、`clsx`、`tailwind-merge`） |
| `runner` | 每台机器一个常驻进程。内核只用 pi 的底层包 `pi-agent-core`（循环、插话、停止），工具、会话存盘、上下文压缩自己写；一个进程里同时跑多个任务。代码只用 Node 的接口，所以既能编译成 Bun 的可执行文件，也能直接用 Node 运行 | `@earendil-works/pi-agent-core`（固定 1.9.1，打包进去）；WebSocket 客户端用运行时自带的 |
| 数据库 | PostgreSQL 16+，只有 server 连接 | — |

仓库结构：**pnpm workspace，源码分成几个包，发布时合成一个**。server 和 runner 各是一个包，互相不引用，只通过 `protocol` 交换消息。发布物仍然只有 `@linghe28322/minibot`：`apps/cli` 在构建时把其余几个包打进去。结构参考了 T3 Code、Trigger.dev、Woodpecker 这类“server + 每台机器一个 agent”的仓库。

```text
package.json              根：脚本和全仓库共用的开发工具
pnpm-workspace.yaml
tsconfig.base.json
.oxlintrc.json  .oxfmtrc.json
.agents/skills/           给 AI 的技能：minibot-icons（图标的绘制规范）
README.md                 仓库首页：是什么、安全取舍、快速开始、架构、当前状态
docs/deploy.md            部署文档：数据库、安装、环境变量、加机器、系统服务、反向代理、webhook、升级和备份
apps/
  cli/                    发布的包 @linghe28322/minibot（命令 minibot）
    src/cli.ts            入口：server | runner | auth（auth 直接转给 pi 的 `auth` 命令）
    tsdown.config.ts      把 server、runner、protocol 和它们的依赖打成 dist/，web 拷到 dist/web/
  server/                 @minibot/server
    src/
      main.ts             启动：检查数据库、迁移、HTTP、WebSocket、拉起本机 runner
      db.ts               连接数据库、检查版本、执行迁移
      schema.ts           11 张表（6.5 节）
      settings.ts         settings 表里的那一行：加入密钥、团队记忆、默认模型、默认时区
      auth.ts             密码哈希与登录会话
      api/                Hono 路由，一类资源一个文件；index.ts 是总装和鉴权，http.ts 是各文件共用的写法。已有：session、invites、members、machines、bots、chats、memory、settings、providers、messages、routines（含 webhook 的入口 /hook/:token）
      testing.ts          只给测试用：每个测试文件一个临时数据库、带 cookie 的测试客户端
      service.ts          --install-service：server 这个服务的设置
      auth-cli.ts         minibot auth：转给 pi 的 auth 命令，凭证存在 <数据目录>/pi
      reset-cli.ts        minibot reset-password：直接连数据库，给一个成员生成重置密码的链接
      resets.ts           重置密码的链接：生成、查状态、使用、作废
      join-key.ts         加入密钥：现在生效的是哪一把（环境变量盖过数据库里的），更换
      hub.ts              runner 连接、任务下发与事件汇总、任务令牌
      sockets.ts          两个 WebSocket 入口：/ws/runner（runner）和 /ws（网页，用登录的 cookie 鉴权）
      events.ts           推给网页的事件：发给所有在线的网页或只发给一个登录会话；校验并分发网页发来的消息
      persist.ts          runner 报上来的事落库：机器上线下线、台账副本、Bot 记忆副本
      host-bot.ts         首次初始化时建主机 Bot，只建一次
      host-runner.ts      主机 runner 的启动参数和环境变量：去掉数据库地址、模型凭证和 --env-file
      llm.ts              server 端与 pi 的全部接触面：ModelRuntime、模型转发（/api/stream）、网页登录
      runs.ts             消息和任务：存消息、找出要唤醒的 Bot、插话还是新任务、下发、回复落库与流式推送、失联、重启后的收拾
      prompt.ts           唤醒 Bot 时用到的文字：解析 @、拼提示词、插话的写法、机器离线和没有模型时替 Bot 说的话
      routines.ts         例行任务：routine 工具的处理函数、定时（croner）、webhook、触发和交接、上次结果
    drizzle.config.ts     只用来生成迁移 SQL
    drizzle/              生成的迁移 SQL，随包发布
  runner/                 @minibot/runner
    src/
      main.ts             连接 server、重连、收发消息、断线补发
      home.ts             数据目录、机器 id、各 Bot 的目录和 Bot 记忆
      pi.ts               runner 端与 pi 的全部接触面：pi-agent-core 的 Agent、经 server 转发模型请求的 streamProxy、上下文压缩的调用
      prompt.ts           系统提示词
      tools.ts            bash、read、write、edit 四个工具
      routine.ts          routine 工具：给模型的参数，整理成协议里的参数
      calls.ts            需要 server 执行的工具调用：发 call、等 result、重连后重发、超时
      sessions.ts         会话存盘与续接、上下文压缩
      oplog.ts            操作日志
      ledger.ts           机器台账
      service.ts          --install-service：runner 这个服务的设置
      bin.ts              可执行文件 minibot-runner 的入口
      launch.ts           记着是哪种启动方式，命令行参数从哪取
    build.ts              调用 bun build --compile 编译各平台的可执行文件（pnpm build:runner）
  web/                    @minibot/web（约定见 apps/web/AGENTS.md）
    index.html  vite.config.ts
    src/
      main.tsx            入口：请求缓存和路由
      routes.tsx          路由表，地址只在这里定义
      index.css           设计 token，取值来自 DESIGN.md
      pages/              一个页面一个文件：取数据、处理跳转；gate.tsx 按登录状态分流，shell.tsx 是外框和侧栏
      views/              每个页面的界面，只接收数据和回调；pages/ 和 design/ 共用
      design/             设计稿（地址 /design）：假数据、模拟 Bot 执行的假后端、组件一览
      components/         共用组件；components/ui/ 放从 shadcn/ui 拷进来的组件，components/chat/ 放对话的零件
      components/bot-avatar.tsx  Bot 头像：六种身体加眼睛，神态随状态变化
      components/icon.tsx        图标组件，全站只有这里写 <svg>
      components/icon-glyphs.ts  全部图标的图形
      lib/api.ts          唯一发 HTTP 请求的地方，接口用 protocol 里 Api 的键指定
      lib/keys.ts  lib/queries/   查询键；每类资源的查询和修改
      lib/socket.ts  events.ts  live.ts   /ws：会重连的连接、事件怎么改缓存、接到请求缓存上
      lib/messages.ts     一个对话的消息缓存：分页、插入新消息、按段追加和替换
      lib/use-conversation.ts  对话页和群聊页共用的取数据：消息、发送、停止、往上翻
packages/
  protocol/               @minibot/protocol
    src/index.ts          runner ↔ server 的消息类型与校验（6.3 节）
    src/api.ts            网页 ↔ server 的接口约定：资源类型、全部 HTTP 接口、/ws 推送事件（用 `@minibot/protocol/api` 引用，只有类型）
  service/                @minibot/service
    src/index.ts          生成 systemd 的 unit 文件和环境变量文件，注册并启动服务；server 和 runner 共用
  lint-rules/             @minibot/lint-rules
    src/index.ts          本仓库自己的 oxlint 规则（注释规范、图标只写在一处）
```

目前建好的：`protocol` 的全部消息；runner 的全部文件（`--install-service` 没有在真实的 systemd 上跑过）；server 的 `llm.ts`（只有转发，没有网页登录）、`hub.ts`（只管执行中的任务，结束后交给 `runs.ts` 落库并从内存里清掉；`routine` 的 `call` 交给 `routines.ts` 处理）和拉起主机 runner（M0 临时的开发接口 `dev.ts` 已经删掉）；server 的数据库层（`db.ts`、`schema.ts` 和第一份迁移）、`settings.ts`、账号接口（首个账号、登录登出、邀请注册、成员列表）；机器、Bot、对话列表、团队记忆、设置的接口，runner 上报内容的落库，首次初始化时自动建主机 Bot，推给网页的 `/ws`；`protocol` 的 `api.ts` 定下了 v1 全部网页接口的类型，取消息和发消息、停止任务也已经实现（`runs.ts`、`api/messages.ts`），用真实模型经 HTTP 接口和 `/ws` 走通过；例行任务也已经实现（`routines.ts`、`api/routines.ts`），server 上 v1 的接口全部做完；模型 provider 的列表、网页登录和退出已经实现（`api/providers.ts`，调用 pi 的部分都在 `llm.ts`）；`web` 已经切到 `api.ts` 的类型并接上接口：登录、首次访问、邀请注册、外框和侧栏、Bot 设置（含 Bot 记忆）、机器、团队记忆、设置、接入模型的弹窗；Bot 的「对话」「例行任务」两个标签和群聊的消息也已经接上，网页没有占位了。在浏览器里对着真实 server 走通过的：账号流程；Bot 的对话和群聊（真实模型：流式回复、工具调用、追问、插话、停止、执行中刷新、往上翻、@ 两个 Bot、离线和失联、两个浏览器会话互相实时可见、窄屏）。之后做了一次整体联调（2026-12-15）：在浏览器里用真实模型走通了第 3 节的 8 个场景和全部页面（首次访问全流程、设置、机器、Bot 设置、团队记忆、例行任务页、两个会话之间的实时更新、断线重连、窄屏、浅色和深色），并用构建产物（不经 Vite）跑了一遍，没有发现不工作的 P0 需求。用源码方式（`node apps/cli/src/cli.ts server`）运行时 server 不托管网页，要用 Vite 或构建产物。其余文件在对应里程碑里添加。pi 的三个包（`pi-coding-agent`、`pi-agent-core`、`pi-ai`）的版本在 `pnpm-workspace.yaml` 的 `catalog` 里一起固定。`apps/server/src/chat.e2e.test.ts` 是对话的端到端测试（建账号、发消息、流式事件、落库、同一对话续接）；`apps/server/src/m0.test.ts` 是 M0 的端到端测试：真实的 runner 进程加 pi 的 faux 模型，不需要网络和凭证。

发布包的构成：除 pi 以外的依赖（包括 `drizzle-orm` 和 `postgres`）都由 tsdown 打进 `apps/cli/dist/`，迁移 SQL 拷到 `dist/drizzle/`，允许打包的依赖要列在 `tsdown.config.ts` 的 `deps.onlyBundle` 里，漏列时构建报错。server 用的 `pi-coding-agent` 不打包（它有运行时动态加载的部分），是发布包唯一的运行时依赖。runner 用的 `pi-agent-core` 连同它依赖的 `pi-ai`、`pi-schema`、`partial-json` 打包进去：打包时用不到的代码（包括各家模型厂商的 SDK）会被去掉，内核部分约 0.2 MB。

runner 的可执行文件用 `bun build --compile` 从同一份 runner 代码编译，每个平台一个文件（里面带着 Bun 的运行时）：Linux x64 和 arm64 各约 104 MB，macOS arm64 约 85 MB。Linux 的版本动态链接 glibc，Alpine 这类用 musl 的系统跑不了；x64 用的是不要求 AVX2 的 baseline 版本。可执行文件不读启动目录里的 `.env`。Bun 只是构建工具和这个可执行文件的运行时：代码不调用 Bun 专有的接口，开发、测试和主机上的 runner 都用 Node。

在 macOS arm64 上实测（连上 server 的完整 runner，真实模型，常驻内存）：Bun 编译的可执行文件刚连上 28 MB，单个任务执行时 32～33 MB，5 个任务并发峰值 42 MB；Node 跑发布包里的 bundle 空闲 72 MB，跑完一个任务后 93 MB；Node 直接跑源码（开发时的主机 runner）空闲 110 MB，5 个并发约 120 MB。

工具链（`pnpm check` 一条命令跑完格式、lint、knip 和类型检查）：

| 用途 | 做法 |
|---|---|
| 包管理 | pnpm workspace。每个包只能引用自己声明的依赖 |
| 开发时运行 TypeScript | Node 直接运行 `.ts`（`node --env-file-if-exists=.env --watch apps/cli/src/cli.ts server`），不用 tsx |
| 构建 | `vite build` 构建 web，`tsdown` 把其余代码打成 `apps/cli/dist/`；`bun build --compile` 按平台编译 runner 的可执行文件 |
| 格式化 | oxfmt（`docs/` 和 `DESIGN.md` 不参与） |
| lint | oxlint。另有一条规则禁止用相对路径引用别的包，三条自己写的规则检查注释：只用中文、每个文件开头有模块注释、每个导出有 JSDoc；还有一条禁止在图标组件以外写 `<svg>` |
| 没用到的代码和依赖 | knip |
| 类型检查 | `tsc --noEmit`，每个包各跑一次 |
| 测试 | Node 自带的 `node --test`，会读根目录的 `.env`。需要数据库的测试各自建一个临时库（`minibot_test_…`），跑完删掉；没有 `DATABASE_URL` 时这些测试明确地跳过 |
| 数据库迁移 | 改了 `schema.ts` 后跑 `pnpm --filter @minibot/server db:generate -- --name <说明>`，把生成的 SQL 和 `meta/` 一起提交；server 启动时自动执行 |
| 命令行参数 | Node 自带的 `util.parseArgs` |
| 密码哈希 | Node 自带的 `crypto.scrypt` |

代码约束：相对导入写 `.ts` 扩展名；跨包引用用包名（`@minibot/protocol`）；不用 `enum` 等 Node 无法直接运行的 TypeScript 语法（`erasableSyntaxOnly` 会报错）。

### 6.2 runner

- 启动后主动连 server（WebSocket，出站连接），发 `hello`。
- 主机上的 runner 由 server 拉起：`minibot server` 开始监听后，用 Node 启动 `runner` 子进程，连 `127.0.0.1`，带上加入密钥和机器名「主机」。除了启动方式和运行时，它和其他机器上的 runner 没有区别。
- 内核是 `pi-agent-core` 的 `Agent`：模型与工具之间的循环、插话（`steer`）、停止（`abort`）、工具调用前后的钩子都用它的。收到 `job` 就立即开始，不排队；每个任务一个 `Agent` 实例，多个任务在同一个进程里并发。
- 模型请求不从机器直接发出，用 `pi-agent-core` 自带的 `streamProxy`：它把模型、请求上下文和选项用 HTTP 发给 server 的 `/api/stream`，再把 server 流回来的事件还原成 pi 的事件。请求带的令牌是 server 在 `job` 里下发的任务令牌，机器上没有任何模型凭证。
- server 端（`apps/server/src/llm.ts`）按 `streamProxy` 的格式实现 `/api/stream`：用任务令牌认出是哪个 Bot，用 pi 的 `ModelRuntime` 读取 `~/.minibot/pi` 里的凭证并调用上游，把事件流回，按 Bot 记录用量；发给上游的会话标识由 server 按「Bot + 会话」算出，同一段对话每次请求都相同。pi 只提供了客户端，这个接口要自己写。两端传的都是 pi 自己的统一格式，不做各家协议之间的转换，所以账号登录这类特殊的鉴权也由 server 上的 pi 处理。
- 网页登录也在 `apps/server/src/llm.ts`：调用 `ModelRuntime.login(provider, 类型, interaction)`，其中 `interaction.prompt`（文本、密钥、选项）和 `interaction.notify`（授权链接、设备码、提示信息）经 WebSocket 转给发起登录的那个浏览器，用户的回答再传回来；关闭弹窗即取消。API key 就是一次密钥输入。
- 工具自己实现（`tools.ts`）：`bash`、`read`、`write`、`edit`，以 runner 的系统用户身份直接操作本机；另有 `routine`（`routine.ts`，创建、查看、修改、删除），Bot 调用时 runner 发 `call` 消息请 server 执行，把结果作为工具结果交还给模型，server 只允许 Bot 操作自己名下的例行任务。发到哪个对话不由模型指定，server 按这次任务所在的对话决定。断线时不立即失败：重连后把还没等到结果的 `call` 原样再发一遍，server 按调用 id 去重，同一次调用只执行一次；从发起算起 60 秒没有结果就告诉模型失败（没发出去的写明没有执行，发出去没回应的写明不确定是否生效）；任务被停止时不再等。
- 会话自己存盘（`sessions.ts`）：每个会话一个文件，`~/.minibot/bots/<botId>/sessions/<会话 id>.jsonl`，每条消息和工具调用追加一行；会话 id 相同的下一个任务读回它继续。它同时就是完整工作日志。会话 id 由 server 在 `job` 里给，runner 不关心它的含义：成员发消息或 @ 触发的任务用对话的 id，所以每个 Bot 在每个对话里固定是一个文件；例行任务每次触发用一个新的 id（R-5）。
- 上下文压缩自己实现（`sessions.ts`）：估算超过模型上下文长度的 75% 时，请模型把较早的部分总结成一段，替换掉原文，保留最近约 30%；会话文件里追加一行压缩记录，原文仍然留着，下次读回时只取摘要和保留的消息。
- 系统提示词自己写：一段固定说明（你在哪台机器上、有哪些工具、改动后更新台账、自己的目录在哪、本机其他 Bot 的目录都在 `~/.minibot/bots/` 下），加上 Bot 的职责说明、团队记忆、Bot 记忆、本机台账。不替 Bot 决定要看什么日志。
- 订阅 `Agent` 的事件：带上任务内递增的序号发给 server。每个任务的事件先放进内存里的发件箱，断线时 runner 继续执行、按 1～30 秒退避重连；连上后 server 在 `welcome` 里回每个任务已收到的序号，runner 只补发之后的，收到 `ack` 才丢掉这个任务。被 server 拒绝（加入密钥或协议版本不对）时退出；其中每次 `bash`、`write`、`edit` 执行结束时，往这个 Bot 自己的 `oplog.jsonl` 追加一行。
- 任务结束时上报状态；台账、Bot 记忆有变化时一并上报内容。token 用量不由 runner 上报：server 在 `/api/stream` 里按任务令牌直接统计。
- 如果 M0 发现多个 `Agent` 不能在一个进程里并发，退回为每个任务起一个子进程，其余设计不变。

### 6.3 runner ↔ server 协议

WebSocket，JSON 消息：

| 方向 | 消息 | 说明 |
|---|---|---|
| R→S | `hello` | 加入密钥、机器 id（首次运行时生成）、机器名、系统、架构、runner 版本、协议版本、是否主机、还没收到 `ack` 的任务、台账全文 |
| S→R | `welcome` | 对 `hello` 的回复：每个任务 server 已收到的最大序号，runner 从这之后补发 |
| S→R | `job` | 任务 id、会话 id、任务令牌、Bot（id、名称、职责说明）、所用模型的元数据、团队记忆、提示词（server 拼好的：对话里这个 Bot 上次发言之后的新消息和这次的指令；例行任务是交接和指令） |
| S→R | `steer` / `abort` | 插话 / 停止 |
| R→S | `event` | 序号，加一条事件：文字增量、一段完整文字、工具开始、工具结束（结果截断到 4 KB） |
| R→S | `done` | 序号、状态、错误信息、台账（有变化时）、Bot 记忆（有变化时） |
| S→R | `ack` | 已收到 `done`，runner 丢掉这个任务的缓存 |
| R→S（HTTP） | `POST /api/stream` | 模型转发，请求和响应的格式由 pi 的 `streamProxy` 决定：请求体是模型、请求上下文和选项，用任务令牌鉴权；响应是流回的事件。断开连接即取消 |
| R→S / S→R | `call` / `result` | Bot 调用 `routine` 工具时，请 server 执行并取回结果。`call`：任务 id、调用 id（runner 生成，重发时不变）、工具名、参数（创建 / 查看 / 修改 / 删除；定时是 cron 或一次性的时间，可带时区；是否开 webhook）。`result`：调用 id，成功时带给模型看的内容，失败时带原因。一问一答，不带序号 |

### 6.4 一次任务的流程

```mermaid
sequenceDiagram
  participant U as 成员（Web）
  participant S as server
  participant R as runner（pi 底层内核）
  participant M as 模型

  U->>S: 发消息 "@备份助手 …"
  S->>S: 写消息，创建任务
  S->>R: job（Bot 配置、团队记忆、提示词：对话里的新消息和这次的指令）
  R->>R: 读回该 Bot 在这个对话里的会话，附上 Bot 记忆和台账
  R->>S: 模型请求（POST /api/stream）
  S->>M: 转发（用 server 上的凭证），结果流回 runner
  R->>R: 每次命令、改文件 → 追加到该 Bot 自己的 oplog.jsonl
  R-->>S: event（文字增量、工具调用）
  S-->>U: 推送流式输出
  U->>S: 插话 / 停止
  S->>R: steer / abort
  R-->>S: done（状态、台账）
  S->>S: 保存 Bot 的回复，更新任务状态
```

### 6.5 数据表

| 表 | 内容 |
|---|---|
| `users` | 邮箱（小写、唯一）、名称、密码哈希（scrypt） |
| `sessions` | 登录会话：只存 cookie 里随机串的哈希、所属成员、过期时间。有效期 30 天，剩下不到一半时用到就续满 |
| `invites` | 邀请：随机串的哈希、谁建的、过期时间、被谁用了。7 天有效，一条只能注册一个账号 |
| `password_resets` | 重置密码的链接：随机串的哈希、给哪个成员、谁生成的（空表示命令行生成的）、过期时间、用掉的时间、作废的时间。24 小时有效，一次性 |
| `machines` | id（runner 的机器 id）、名称、系统、架构、runner 版本、是否主机、台账副本与同步时间、最后在线时间。**是否在线不落库**，以 hub 里有没有连接为准 |
| `bots` | 名称（不区分大小写全团队唯一）、所在机器、职责说明、选用的模型、Bot 记忆副本与同步时间 |
| `channels` | 对话：某个 Bot 自己的对话（每个 Bot 一个），或群聊（有名称） |
| `messages` | 所属对话、作者（成员 / Bot / 例行任务；例行任务另存它的 id、触发时的名称和触发方式）、内容分段（JSON）、例行任务的触发标记、对应的任务 |
| `runs` | id 就是任务 id；对话、会话 id、Bot、状态、错误信息、四个 token 用量、例行任务的触发标记、开始和结束时间 |
| `routines` | 所属 Bot、名称、指令、cron 与它的中文说法或一次性时间、时区（空表示用团队默认时区）、webhook 随机串、目标对话、是否启用、下次与上次触发时间、上次结果、累计次数 |
| `settings` | 只有一行：加入密钥（第一次启动时生成）、团队记忆、默认模型、默认时区、主机 Bot 是否已建过 |

删除规则：移除机器时，上面的 Bot 连同它们自己的对话、任务、例行任务一起删除；Bot 或成员被删后，它们在群聊里的消息保留。主键都是文本。

文字增量只实时推给前端，不入库；入库的是 Bot 的完整回复和工具调用（结果截断到 4 KB）。

任务状态：

```text
running → succeeded | failed | cancelled
```

机器断线期间，执行中的任务显示为"失联"（只在接口和事件里，数据库里仍是执行中）；重连后以机器上报的状态为准，runner 不再报告的任务标成失败。runner 进程重启时，未完成的任务标记为失败，不自动重跑。server 重启时，开始接受连接之前把库里还是执行中的任务都标成失败（「server 重启，任务中断」），回复里还在执行的工具调用改成出错；之后 runner 重连时带来的这些任务由 server 让它停掉。执行中每 2 秒把已经完成的段落写一次库，所以 server 意外退出也只丢最后一两秒的内容。

## 7. 里程碑

开发由 AI 完成，里程碑只表示先后顺序和每一步的完成标志，不估工期。

| 里程碑 | 交付 | 完成标志 |
|---|---|---|
| M0 技术验证 | **模型转发**（runner 的 `streamProxy` ↔ server 的 `/api/stream`，含一次账号登录的 provider）；runner 用 `pi-agent-core`：执行任务、流式事件、插话、停止；自己写的四个工具、会话存盘与同一会话续接、上下文压缩、操作日志、`routine` 工具；**同一进程并发多个任务**；**用 Bun 编译成可执行文件，在 Linux x64 和 arm64 上跑通同样的动作并记录内存**，同一份代码用 Node 也能跑 | 命令行连一个只有 `/api/stream` 和任务下发的最小 server，两个 Bot 同时跑通全部动作，机器上不放任何模型凭证，也没有装 Node |
| M1 对话闭环 | server（含自动拉起的主机 Bot）、Bot 页（对话与设置）、群聊、机器页、流式显示、在网页里接入模型（API key 与账号登录） | 在网页里接入 opencode-go 后，@ 两台机器上的三个 Bot，各自完成一个真实任务 |
| M2 触发与发布 | 例行任务（`routine` 工具、定时与 webhook 触发、Bot 页里的例行任务标签）、团队记忆、台账同步、`--install-service`、部署文档、发布 npm 包和各平台的 runner 可执行文件 | 第 1 节成功标准 1、2 达成，交付种子团队 |

开发、调试和验收统一用 opencode-go 里的 DeepSeek V4.1 Flash（pi 的 `opencode-go/deepseek-v4.1-flash`）。开发时把 key 写进仓库根目录的 `.env`（`OPENCODE_API_KEY=…`，不提交），`pnpm dev:server` 会读它。

## 8. 风险

| 风险 | 影响 | 应对 |
|---|---|---|
| 多个任务不能在一个进程里并发 | runner 单进程方案不成立 | 每个任务是独立的 `Agent` 实例，工具的工作目录由自己的代码管，预计可行；M0 验证，不行就退回为每个任务一个子进程 |
| 内核嵌在 runner 进程里 | 内核崩溃会带崩 runner，这台机器上所有执行中的任务丢失 | 系统服务自动重启；任务标记失败，由人重新 @ |
| webhook 被高频调用 | 每次调用都开始一个任务，消耗 token，任务大量并发 | v1 不限流，由调用方控制频率；Bot 页里显示上次触发时间和累计次数 |
| server 没有公网地址 | 外部服务（GitHub、云上的监控）调不到 webhook；不在同一个网络里的机器连不上 server | 需要这两样时，把 server 放在有公网地址的机器上；只在办公室里用不受影响 |
| 模型目录随 pi 的版本固定 | pi 版本固定在 1.9.1，目录就是这个版本自带的；之后新出的模型选不到 | 升级 pi 时更新；急用时在 server 的 `models.json` 里当作自定义 provider 填 |
| 账号登录没有走到底 | 用 API key 的 provider 已经跑通（opencode-go 的 `deepseek-v4.1-flash`）：网页里接入、存下凭证、用它调用模型、退出都验证过。账号登录只验证到「去浏览器授权」那一步（openai-codex 的浏览器方式和设备码方式、anthropic 的两种方式，给出的链接、设备码、要粘贴回来的内容都对），授权之后拿回令牌、存凭证、令牌刷新，以及用它经 `/api/stream` 转发，都没有验证；其余支持账号登录的 provider 没有试过 | 需要一个能用账号登录的 provider 才能验证；API key 方式不受影响 |
| runner 的可执行文件没有在 Linux 上跑过 | macOS arm64 上已经用真实模型跑通：工具调用、同一会话续接、停止、断线重连、5 个任务并发。Linux x64 和 arm64 的两个文件只确认能编译、架构正确，没有运行过；长时间运行也没测过。`--install-service` 只在 macOS 上测过报错的路径，读写 `/etc`、调用 `systemctl` 的部分一次都没有真正执行过 | 代码只用 Node 的接口，Bun 上有问题时用 Node 运行同一份代码（D-5 的 npm 方式）；交付前在 Linux 两个架构和真实的 systemd 上把这些动作跑一遍 |
| 工具和上下文压缩是自己写的 | 不如完整的 pi 成熟：长输出的处理、编辑时的容错、压缩后丢信息，都要自己打磨 已经修掉的一个：pi 默认并行执行同一批工具调用，同一个文件上的几次 `edit` 会互相覆盖，现在同一路径上的 `write` 和 `edit` 排队执行 | 参照 pi 的实现；种子期收集出问题的任务 |
| 账号登录的跳转到不了 server | 浏览器和 server 不在同一台机器时，要多一步把跳转后的地址粘贴回来 | 网页上给出明确提示；用设备码登录的 provider 和 API key 不受影响；终端命令作为备用 |
| 团队共用订阅账号 | 账号登录得到的是个人订阅的凭证，经 server 给整个团队的 Bot 用，可能不符合该服务的条款 | 由用户自己判断；API key 方式不受影响 |
| 主机上的 Bot 读得到 server 的凭证 | 主机 runner 的环境里已经不带数据库地址和模型的 key，但主机上的 Bot 和 server 是同一个系统用户，`<数据目录>/pi/auth.json`、server 进程的环境、`.env` 文件，Bot 执行的命令都读得到。「机器上没有任何模型凭证」对主机这一台不成立 | v1 的前提是所有成员都被信任；要隔离就让 server 和主机 runner 用不同的系统用户运行，v1 不做 |
| pi 的接口变动快 | 升级时 runner 和 server 要改 | 固定版本；与 pi 的接触面集中在两个文件（`apps/runner/src/pi.ts`、`apps/server/src/llm.ts`） |
| 需要自己安装 PostgreSQL | 部署门槛高于一条命令 | 文档说明如何安装和建库；server 启动时自检，连不上时提示怎么做 |

## 9. 待决问题

1. 目标机器具体是哪些？runner 现在是不依赖 Node 的单个可执行文件，空闲时实测约 28 MB 内存，但它仍然需要完整的操作系统来执行命令和读写文件，所以单片机（ESP32、STM32 这一类）跑不了，树莓派这类能跑 Linux 的小板子可以。要支持单片机就得换一种做法（见下），需要先确定目标设备。Windows 机器多的话，Windows 的可执行文件、服务注册和 PowerShell 工具也要提到 P0。
   - 不改设计：Bot 住在旁边一台普通机器上，通过串口或网络去管单片机。
   - 改设计：设备上只放一个很小的原生代理，负责执行命令；模型循环放在 server 或别的机器上。
2. 例行任务在 Bot 页里允许成员停用、删除、立即触发（当前设计），还是连这些也只能通过 Bot？
3. 同一种 Bot（比如备份助手）想在多台机器上都有时怎么办？当前设计是在每台机器上各建一个，“一键复制到其他机器”（N-7）排在 P1。另一种做法是建一次、挂到多台机器上，但那样每次找它都得说明是哪一台。v1 按当前设计做，这一条不需要现在决定。
4. ~~runner 的可执行文件从哪里下载？~~ 已定（2026-12-15）：放在 GitHub 的发布页上，机器要能访问 GitHub。不能访问外网的机器，先在别处下载好再拷过去。
