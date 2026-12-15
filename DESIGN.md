---
version: alpha
name: minibot
description: 微小企业的机器运维 Bot 平台。照着 GrokBot 做的聊天界面（近白底、彩色的 Bot 头像、灰色与墨色的气泡、胶囊形的输入框），Bot 执行的命令用 Codex 那样的灰色等宽小行夹在气泡之间。
colors:
  # Bot 头像身体的 6 个颜色，两种模式下相同；眼睛固定是白色
  bot-1: "#4fb8a8"
  bot-2: "#9366f7"
  bot-3: "#ec4899"
  bot-4: "#3b82f6"
  bot-5: "#4cc272"
  bot-6: "#f0752e"
  online: "#0dbb6e"
  light:
    primary: "#111111"
    on-primary: "#ffffff"
    background: "#fcfcfc"
    sidebar: "#f7f7f7"
    surface: "#ffffff"
    surface-muted: "#f2f2f2"
    hover: "rgba(17, 17, 17, 0.06)"
    on-surface: "#111111"
    on-surface-muted: "#666666"
    on-surface-faint: "#8a8a8a"
    outline: "#e3e3e3"
    accent: "#1d58d8"
    accent-container: "rgba(21, 116, 255, 0.12)"
    accent-on-primary: "#8db4ff"
    success: "#0a7a47"
    success-container: "rgba(13, 187, 110, 0.14)"
    attention: "#8f5f00"
    attention-container: "rgba(240, 160, 0, 0.18)"
    error: "#c62828"
    error-container: "rgba(229, 72, 77, 0.12)"
  dark:
    primary: "#f5f5f5"
    on-primary: "#111111"
    background: "#0d0d0d"
    sidebar: "#141414"
    surface: "#171717"
    surface-muted: "#1f1f1f"
    hover: "rgba(255, 255, 255, 0.07)"
    on-surface: "#f5f5f5"
    on-surface-muted: "#a3a3a3"
    on-surface-faint: "#757575"
    outline: "#2a2a2a"
    accent: "#7aa7ff"
    accent-container: "rgba(122, 167, 255, 0.18)"
    accent-on-primary: "#1d58d8"
    success: "#3ddc97"
    success-container: "rgba(61, 220, 151, 0.16)"
    attention: "#f0b849"
    attention-container: "rgba(240, 184, 73, 0.16)"
    error: "#ff8583"
    error-container: "rgba(255, 133, 131, 0.16)"
typography:
  display:
    fontFamily: &sans 'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.25
  headline-lg:
    fontFamily: *sans
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.3
  headline-md:
    fontFamily: *sans
    fontSize: 17px
    fontWeight: 600
    lineHeight: 1.4
  body-lg:
    fontFamily: *sans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
  body-md:
    fontFamily: *sans
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.6
  body-sm:
    fontFamily: *sans
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.55
  title:
    fontFamily: *sans
    fontSize: 15px
    fontWeight: 500
    lineHeight: 1.35
  label-lg:
    fontFamily: *sans
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
  label-md:
    fontFamily: *sans
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.4
  label-sm:
    fontFamily: *sans
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
  mono-md:
    fontFamily: &mono 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, "PingFang SC", "Microsoft YaHei", monospace'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.55
  mono-sm:
    fontFamily: *mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: 6px
  md: 10px
  lg: 12px
  xl: 16px
  2xl: 20px
  3xl: 24px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  bubble-gap: 6px
  turn-gap: 20px
  gutter: 24px
  gutter-mobile: 16px
  sidebar-width: 280px
  content-max: 860px
  page-max: 1120px
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: cubic-bezier(0.4, 0, 0.2, 1)
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 120ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
  working:
    duration: 1200ms
    delay: 0ms
    timingFunction: ease-in-out
components:
  button-primary:
    backgroundColor: "{colors.light.primary}"
    textColor: "{colors.light.on-primary}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    height: 34px
    padding: 0 16px
  button-secondary:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    height: 34px
    padding: 0 16px
  button-ghost:
    backgroundColor: "{colors.light.background}"
    textColor: "{colors.light.on-surface-muted}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    height: 34px
    padding: 0 10px
  button-danger:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.error}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    height: 34px
    padding: 0 16px
  button-danger-confirm:
    backgroundColor: "{colors.light.error-container}"
    textColor: "{colors.light.error}"
  icon-button:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    rounded: "{rounded.full}"
    size: 36px
  sidebar-row:
    backgroundColor: "{colors.light.sidebar}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.title}"
    rounded: "{rounded.lg}"
    height: 60px
    padding: 0 10px
  sidebar-row-selected:
    backgroundColor: "{colors.light.hover}"
  avatar-bot:
    backgroundColor: "{colors.bot-1}"
    size: 40px
  avatar-member:
    backgroundColor: "{colors.light.surface-muted}"
    textColor: "{colors.light.on-surface-muted}"
    rounded: "{rounded.full}"
    size: 28px
  status-dot:
    backgroundColor: "{colors.online}"
    rounded: "{rounded.full}"
    size: 12px
  status-chip:
    backgroundColor: "{colors.light.surface-muted}"
    textColor: "{colors.light.on-surface-muted}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.full}"
    height: 22px
    padding: 0 9px
  status-chip-success:
    backgroundColor: "{colors.light.success-container}"
    textColor: "{colors.light.success}"
  status-chip-running:
    backgroundColor: "{colors.light.accent-container}"
    textColor: "{colors.light.accent}"
  status-chip-attention:
    backgroundColor: "{colors.light.attention-container}"
    textColor: "{colors.light.attention}"
  status-chip-error:
    backgroundColor: "{colors.light.error-container}"
    textColor: "{colors.light.error}"
  tag:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface-muted}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.sm}"
    height: 20px
    padding: 0 7px
  segmented-control:
    backgroundColor: "{colors.light.surface-muted}"
    textColor: "{colors.light.on-surface-muted}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 3px
  segmented-control-selected:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    rounded: "{rounded.full}"
    height: 28px
    padding: 0 12px
  bubble-bot:
    backgroundColor: "{colors.light.surface-muted}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.2xl}"
    padding: 9px 16px
  bubble-self:
    backgroundColor: "{colors.light.primary}"
    textColor: "{colors.light.on-primary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.2xl}"
    padding: 9px 16px
  tool-line:
    backgroundColor: "{colors.light.background}"
    textColor: "{colors.light.on-surface-muted}"
    typography: "{typography.mono-md}"
    padding: 2px 16px
  tool-block:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.mono-md}"
    rounded: "{rounded.lg}"
  tool-output:
    backgroundColor: "{colors.light.surface-muted}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.mono-sm}"
    padding: 10px 14px
  composer:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.body-lg}"
    rounded: "{rounded.3xl}"
    height: 52px
    padding: 7px 8px 7px 22px
  card:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    rounded: "{rounded.xl}"
    padding: 16px
  input:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 12px
  copy-field:
    backgroundColor: "{colors.light.surface-muted}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.mono-md}"
    rounded: "{rounded.md}"
    padding: 8px 12px
  mention:
    textColor: "{colors.light.accent}"
  mention-on-primary:
    textColor: "{colors.light.accent-on-primary}"
  dialog:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    rounded: "{rounded.3xl}"
    padding: 24px
    width: 440px
---

# minibot 设计规范

页面有哪些、每页放什么，以 `@docs/prd/v1-prd.md` 4.8 节和 `@docs/architecture/05-v1-ui.html` 为准。这份文件只规定它们长什么样、怎么说话。上面 YAML 里的值是唯一的取值来源，正文解释怎么用。效果图在 `@docs/architecture/08-v1-design.html`。

## Overview

minibot 是给微小企业用的机器运维助手：侧栏是一列 Bot，点开就和它对话，让它在自己的机器上查问题、改配置。用的人不一定是专职运维，所以它首先是一个聊天软件，像给同事发消息；内容又是命令、路径和日志，所以机器说的话要像终端一样准确。

三条原则：

1. **它是聊天软件，不是控制台。** 近白的底，一列彩色的 Bot 头像，灰色和墨色的气泡，一个胶囊形的输入框。除此以外的东西越少越好。
2. **颜色只做两件事。** 一是认出这是哪个 Bot（头像）；二是说明状态（绿、蓝、琥珀、红的小标签）。其余全是黑、白和不带色偏的灰。
3. **说的话在气泡里，做的事在气泡之间。** Bot 的结论是气泡；它执行的每条命令是气泡之间的一行灰色等宽小字，默认收起。

风格的主体照 GrokBot，运维特有的部分取自 Codex：

| 来源 | 取了什么 | 没取什么 |
|---|---|---|
| GrokBot（界面的主体） | 近白的底和略深的侧栏；侧栏是 Bot 列表，每行一个 40px 的彩色头像、名称、一行灰字，头像上有在线圆点；头像是带两只眼睛的彩色小身体，神态随它在做的事变化；Bot 的话是靠左的灰色气泡，我的话是靠右的墨色气泡，连续的气泡紧挨着；居中的灰色时间和事件行；执行中是三个用 Bot 自己颜色的跳动圆点；胶囊形的输入框和墨色的圆形发送按钮；胶囊按钮；带浅色底的状态标签；白底细描边的卡片；例行任务前面的时钟图标 | 头像的具体形状和斜着的眼睛（用自己的六种身体和竖着的眼睛）、专有字体、置顶的大头像宫格、搜索框、语音按钮、行内代码用的红字 |
| Codex（机器做了什么） | 工具调用是一行不带框的灰色等宽小字，点开才出现边框和输出；输出、命令、链接用等宽字体放在灰底的块里；每次任务结束后一行很小的「完成 · 48 秒」 | 右侧的差异面板、增删行数、把多条命令合并成一句「执行了 3 条命令」 |

## Colors

浅色和深色各一套，token 同名，按 `prefers-color-scheme` 跟随系统，设置里可以手动切换。组件 token 里写的是浅色值，深色模式换成 `colors.dark` 下的同名 token。灰阶不带色偏（R、G、B 相等）。

- **底色四层。** `background` 是主区域，近白；`sidebar` 是侧栏，比主区域深一点；`surface` 是放在页面上的白色东西（输入框、卡片、弹窗、展开的工具调用），靠 1px 的 `outline` 和页面区分；`surface-muted` 是灰色的块（Bot 的气泡、命令输出、可复制的内容、标签页的底槽、成员头像）。
- **文字三级。** `on-surface` 正文；`on-surface-muted` 次要信息、时间、工具调用、侧栏第二行；`on-surface-faint` 只用于占位符、禁用态和展开箭头。
- **墨色 `primary`** 用在两个地方：每个区域里最主要的那一个按钮，和我自己发的气泡。深色模式下它变成近白。
- **蓝色 `accent`**：`@提及`、链接、键盘焦点、「执行中」的标签。墨色气泡里的 `@提及` 用 `accent-on-primary`。
- **状态色**都成对出现，字用本色，底用同名的 `-container`：

| token | 标签上的词 |
|---|---|
| `success` | 完成、在线 |
| `accent` | 执行中 |
| `attention` | 失联 |
| `error` | 失败 |
| 灰（`surface-muted` 底、`on-surface-muted` 字） | 已停止、离线、已停用（这些不是坏事，不用红色） |

- **Bot 头像色** `bot-1` 到 `bot-6`：饱和的纯色，按 Bot 的 id 的哈希取一个（改名后不变），两种模式下相同，所以颜色就是这个 Bot 的身份。眼睛固定是白色。这个颜色还用在一个地方：侧栏里这个 Bot「执行中」时的三个跳动圆点。
- **在线圆点** `online`：头像右下角的小圆点，两种模式下相同。

正文和标签的文字与底色的对比度不低于 4.5:1（`on-surface-faint` 不低于 3:1）。状态标签只放在 `background` 和 `surface` 上，不放进灰色气泡里。

## Typography

只用系统字体，不加载网络字体：server 可能装在连不上外网的办公室里，中文也没有合适的可嵌入字体。

- **字号**：最小 12px。气泡里的字 15px，列表、表格、表单 14px，输入框 16px（避免 iOS 聚焦时放大页面）。
- **字重**只有三个：400 正文，500 名称和按钮，600 标题和成员头像上的字。
- **字距**一律为 0。中文不加负字距，也不用全大写加宽字距的小标题；分组标题和表单标签就是 `label-md` 加 `on-surface-muted`。
- **行高**：中文正文 1.6，标题 1.25 ~ 1.4。
- **等宽** `mono-md` / `mono-sm`：命令、文件路径、webhook 链接、加入密钥、cron 表达式、模型名、token 用量。表格里的数字列加 `font-variant-numeric: tabular-nums`。

| token | 用在 |
|---|---|
| `display` | 首次访问和登录页的标题、设备码，全站只在这几处出现 |
| `headline-lg` | 页面标题（机器、团队记忆、设置） |
| `headline-md` | 弹窗标题 |
| `title` | 侧栏里的 Bot 名、对话顶栏的名称、卡片标题 |
| `body-lg` | 输入框里的文字 |
| `body-md` | 气泡里的文字、台账和团队记忆的正文 |
| `body-sm` | 表格、表单、例行任务的指令 |
| `label-lg` | 按钮 |
| `label-md` | 侧栏第二行、分组标题、表头、表单标签、标签页 |
| `label-sm` | 时间、事件行、任务结束后的那一行、状态标签、群聊里气泡上方的名字 |

## Layout

间距以 4px 为基数，只用 4 / 6 / 8 / 12 / 16 / 20 / 24 / 32。

- **整体**：左边固定 `sidebar-width` 的侧栏（`sidebar` 底色），右边是主区域（`background`），中间一条 1px 的 `outline`。
- **侧栏**从上到下：产品名；Bot 列表（每行 60px：40px 头像、名称、第二行「所在机器 · 状态」）；「群聊」分组（每行 40px）；底部是机器、团队记忆、设置和当前成员（每行 40px，图标放在一个 30px、不带描边的白色圆里）。行内左右 10px，行与行之间 2px。当前成员那一行的右边是一个文字按钮「退出登录」（`button-ghost`）。
- **对话页**：顶栏高 56px，下面一条 1px 的线。左边是 24px 头像、名称、一行灰字「住在 file-server · Ubuntu 24.04」；右边是「对话 / 例行任务 / 设置」的分段控件。群聊的顶栏左边是 `#`、群聊名，右边是群里出现过的 Bot 的头像。Bot 的对话和群聊都是一条按时间排列的消息流，没有线程，没有会话列表，也没有「新话题」按钮。
- **消息区**：内容居中，最宽 `content-max`。同一方连续发的气泡之间 `bubble-gap`（6px），换一方说话时 `turn-gap`（20px）。Bot 的气泡最宽 86%，我的气泡最宽 76%。输入框固定在底部，离底边 16px。
- **机器、团队记忆、设置**：内容居中，最宽 `page-max`，左右留 `gutter`。
- **表格**行高 48px，单元格左右 12px。**卡片**内边距 16px，卡片之间 12px。
- **窄屏（小于 768px）**：侧栏收成抽屉；表格每行变成一张卡片；左右留 `gutter-mobile`；可点的东西高度不小于 40px。

## Elevation & Depth

平的。层次靠底色差一级和 1px 的 `outline`。

- 侧栏和主区域：底色不同，加一条 1px 的线。
- 卡片、输入框、展开的工具调用：`surface` 加 1px `outline`，没有阴影。
- 悬停和选中：盖一层 `hover`。
- 只有浮在页面上面的东西有阴影：弹窗和下拉菜单（`@` 的 Bot 列表、模型选择）。阴影只有一种，浅色 `0 12px 32px rgba(0, 0, 0, 0.10)`，深色 `0 12px 32px rgba(0, 0, 0, 0.5)`，同时保留 1px `outline`。弹窗背后压一层 `rgba(0, 0, 0, 0.4)` 的遮罩。
- 键盘焦点：2px `accent` 色的环，离元素 2px。任何可聚焦的元素都不能去掉它。

## Shapes

圆角大，整体是软的。

| token | 值 | 用在 |
|---|---|---|
| `full` | 9999px | 所有按钮、输入框、状态标签、分段控件、成员头像、侧栏里的图标圆 |
| `3xl` | 24px | 弹窗 |
| `2xl` | 20px | 气泡 |
| `xl` | 16px | 卡片（例行任务、表格、台账、设置分组） |
| `lg` | 12px | 侧栏的行、展开的工具调用 |
| `md` | 10px | 输入控件、可复制的内容、代码块 |
| `sm` | 6px | 行内代码、小标签 |

Bot 的头像是六种彩色身体之一加两只眼睛（见 Components 的「头像」一条），成员的头像是灰色圆形加名字的第一个字。一个有眼睛、一个有字，所以不靠颜色也分得出是人还是 Bot。

图标：自己画，不用第三方图标库。16×16 的画布，只按 16px 显示，`stroke="currentColor"`，线宽 1（取 DeepSeek Harness 图标规范的 Regular 档），图形画在 2 到 14 之间、实际约 12px，圆头圆角，全部是线条。图形在 `apps/web/src/components/icon-glyphs.ts`，画法见 `.agents/skills/minibot-icons/SKILL.md`。不用 emoji 和 Unicode 符号（▸ ■ ⏱）当图标。

## Logo

小写字母 m 加一个圆点：名字的前两个字母 mi。圆点是状态灯，也是 Bot 本身。

- **图形。** 32×32 的画布。m 用线宽 5 的线条画成，圆头圆角，两个拱；圆点在右上角，直径 6.2。文件是 `apps/web/public/logo.svg`（浏览器图标）和 `apps/web/src/components/logo.tsx`（网页里的 `<Logo />`），两个文件的图形必须一致。
- **颜色。** m 用墨色（`on-surface`），圆点用蓝色（`accent`）；深色模式换成各自的深色值。logo.svg 里写的是当前 token 的值，换色时要跟着改。
- **尺寸。** 最小 16px（浏览器标签页）。侧栏里 32px，登录和首次访问页面可以放大到 64px 以上。
- **留白。** 图形四周留出它自身高度的四分之一，不放别的元素。
- **哪里用。** 侧栏左上角、浏览器图标、登录页。一个页面里只出现一次。
- **在网页里用。** 用 `<Logo />`，它跟随页面的深浅色。不要用 `<img>` 引 logo.svg：它只跟随系统的深浅色，不跟随设置里的手动切换。

不要：拉伸或倾斜；给 m 加眼睛或别的图形；把圆点移到别的位置；给圆点加动画；加描边、阴影、渐变；用规定的颜色以外的颜色。

## Motion & Micro-interaction

- 颜色、底色、边框的变化用 `state-change`（100ms）。弹窗和抽屉进入用 `surface-enter`，离开用 `surface-exit`。
- 循环动画只有三处：Bot 头像的神态（眨眼、执行中晃动和左右看、离线时冒出的 z），「执行中」的三个跳动圆点（`working`），和流式输出末尾闪烁的光标 `▍`。头像的动作幅度不超过边长的 5%，一排头像各自从不同的进度开始眨眼，不会同时动。
- 流式文字直接追加，不做逐字淡入。新消息出现时，只有用户本来就在底部才自动滚动。两点补充：自己刚发了一条消息时总是回到底部；窗口尺寸变化、展开工具调用的输出时，原本在底部的也跟到底。往上翻到接近顶部时自动读取更早的消息，位置不跳；读取失败时显示「重试」。
- 展开和收起工具调用的输出不做高度动画，直接显示。
- `prefers-reduced-motion` 下，头像、圆点和光标都静止，神态只靠眼睛的形状表示。

## Voice & Content Strategy

- **语气**：简短、先说结果、带数字。像一个靠谱的同事在汇报，不像系统在通知。不用感叹号，界面文字里不用 emoji，不说「抱歉」「请稍候」。
- **用词固定**，一个概念只用一个词，和 PRD 第 2 节一致：

| 用 | 不用 |
|---|---|
| Bot（B 大写，前后与中文之间留空格） | 机器人、助手、Agent |
| 机器 | 节点、主机（「主机」专指 server 那台机器和首次安装时建在上面的那个 Bot）、设备 |
| 对话、群聊 | 会话、频道、话题、线程 |
| 任务 | 运行、作业、Job |
| 例行任务 | 定时任务、计划任务、Routine |
| 团队记忆、Bot 记忆、机器台账、操作日志、工作日志、加入密钥 | 知识库、清单、审计日志、Token |

- **状态只有这几个词**：任务是「执行中 / 完成 / 失败 / 已停止 / 失联」，机器是「在线 / 离线」，例行任务是「已启用 / 已停用」。
- **按钮**写动作，必要时带上对象：「发送」「停止」「立即触发」「复制链接」「新建 Bot」「保存」「删除这个 Bot」。不用「确定」「提交」。
- **空状态**说这里会有什么，以及怎么让它有：例行任务为空时写「还没有例行任务。到「对话」里告诉它要定期做什么。」
- **出错**说什么坏了、现在怎么办：「连不上 server，正在重连…」「机器离线，未执行。最后在线：昨天 23:47。」
- **和 server 的实时连接断开时**，主区域顶部出现一行 `attention` 色的提示：「和 server 的实时连接断了，正在重连。这期间页面上的状态可能不是最新的。」连上后自动消失。
- **加载和出错按分组显示**：一页里有几组互不相干的数据时（设置页的模型、团队、成员），每组各自显示加载中、出错的原因和「重试」，一组取不到不影响其他组。
- **不能做的事直接说明**，不要让人找按钮：例行任务页底部固定一行「这里不能新建和修改。要改，到「对话」里告诉它。」
- **时间**用 24 小时制：今天写「10:02」，昨天写「昨天 22:14」，更早写「12-19 18:00」，跨年才带年份。耗时写「48 秒」「3 分 12 秒」。例行任务的时间后面带时区：「工作日 09:00（Asia/Shanghai）」。
- **数字和单位**之间留空格（「4 KB」「累计 12 次」）；Bot 回报里的原样输出不改写。
- **标点**用中文全角；提到界面上的名称用「」。
- **名称拼进句子时的空格**：名称挨着中文的那一端是英文字母或数字时留一个空格（「跟 db-01 说点什么」「file-server 的台账」），是中文时不留（「跟主机说点什么」「主机的台账」）；用「」括起来的不加。代码里用 `lib/spacing.ts` 的 `zh` 拼。

## Components

组件用到时再从 shadcn/ui 拷入，按这里的 token 改样式，不另起一套。

**按钮。** 四种，高 34px，行内的小按钮高 28px，全部是胶囊形。`button-primary` 墨色实底，一个区域只放一个（输入框的「发送」、表单的「保存」、弹窗的主操作）；`button-secondary` 是 `surface` 加 1px `outline`，其余操作默认用它，包括「停止」；`button-ghost` 没有边框，悬停时盖 `hover`，用在行内；`button-danger` 是 `error` 色的字，只用于删除和移除，点了之后弹窗确认，弹窗里的确认按钮用 `button-danger-confirm`。`icon-button` 是 36px 的圆，必须有 `aria-label`。禁用态一律是 `on-surface-faint` 的字，不可点。

**侧栏的行（`sidebar-row`）。** 选中和悬停都是盖一层 `hover`。Bot 那一行：40px 头像，右下角一个 `status-dot`（外圈 2px `sidebar` 色的描边），在线是 `online`，离线是 `on-surface-faint`；右边第一行是名称（`title`），第二行是「所在机器 · 状态」（`label-md`、`on-surface-muted`）。这个 Bot 正在执行任务时，第二行最前面加三个用它自己颜色的小圆点，状态写「执行中」。

**头像。** Bot 是一个彩色的小身体加两只竖着的白眼睛，实现在 `apps/web/src/components/bot-avatar.tsx`。

- **身体**有六种：圆（round）、圆角方（squircle）、胶囊（pill）、云（cloud）、六齿的齿轮（gear）、鹅卵石（pebble）。形状和颜色（`bot-1` 到 `bot-6`）都由 Bot 的 id 算出来，共 36 种。
- **神态**表示它此刻在做什么：空闲时偶尔眨眼；执行中身体轻轻上下晃、眼睛左右看；任务完成时眷成两道弯线并跳一下，两颊泛红；失败时眼角下垂；离线时闭眼、变灰，右上角冒出 z（28px 以上才画 z）。
- **在线圆点**只在侧栏和组件页画，描边用头像所在处的底色。
- **成员**是圆形，`surface-muted` 底加名字的第一个字。
- **尺寸**：侧栏 40px，群聊里气泡旁边 28px，顶栏 28px，任务的状态行 20 ~ 22px，表格和行内 20px，空状态和登录页 56 ~ 72px。头像对读屏软件隐藏，名称总是写在旁边。

**状态标签（`status-chip`）。** 一个 6px 圆点加一个词，高 22px，500 字重。默认是灰的；带状态时换成上面表里的那一对颜色，「执行中」的圆点换成三个跳动的小点。状态永远是「颜色加词」，不能只有颜色。用在表格、卡片和 Bot 的设置页里；对话里不用它（见下面的「任务结束行」）。

**小标签（`tag`）。** 例行任务的触发方式（定时 / webhook / 一次性）：1px `outline` 的小方块，不带颜色。

**分段控件（`segmented-control`）。** 「对话 / 例行任务 / 设置」：一个 `surface-muted` 的胶囊槽，里面选中的那一段是 `surface` 底加 1px `outline`；数量直接写在名称后面（「例行任务 3」）。不用下划线式的标签页。

**气泡（`bubble-bot` 与 `bubble-self`）。** Bot 说的话是靠左的 `surface-muted` 气泡；当前登录的成员说的话是靠右的 `primary` 气泡。一次回复里的每个段落是一个单独的气泡，表格和代码块各占一个气泡，宽度可以撑到 100%。气泡里的 Markdown 照常渲染；行内代码是等宽字加一层 `hover` 的底。机器离线时的回复，气泡里的字用 `on-surface-muted`。

**在 Bot 自己的对话里**，气泡旁边不放头像和名字，因为顶栏已经写了是谁。别的成员在这里说的话靠左，按下面群聊的样式带上圆形头像和名字。

**在群聊里**，每个发言的人是一组：左边 28px 头像，右边先是一行 `label-sm` 的名字（成员的名字后面带时间），下面是这一组的气泡和工具调用。Bot 和别的成员都在左边，靠头像的形状区分；我自己的仍然是右边的墨色气泡，不带头像。

**居中的事件行。** `label-sm`、`on-surface-muted`，居中，前面可以带一个 13px 的图标。用在三处：时间分隔（「今天 10:02」「昨天 22:14」）、例行任务触发（时钟图标加「file-server 的例行任务「每日巡检」· 今天 09:00」，webhook 触发的换成链接图标）、Bot 建好、改了或删了例行任务（「已创建例行任务「每日巡检」」「已修改例行任务「每日巡检」」「已删除例行任务「每日巡检」」；Bot 只是查看列表时不显示事件行，调用失败时按普通的工具调用显示）。例行任务触发时，它带来的指令紧跟在事件行下面，作为这个 Bot 的一个气泡；这一次触发的回复（群聊里可能来自几个 Bot）都接在它下面，到下一条事件行或成员的消息为止，中间不插时间分隔。

**工具调用（`tool-line`、`tool-block`、`tool-output`）。** 夹在气泡之间，和气泡里的字左对齐。收起时是一行不带框的灰色等宽小字：前面一个 16px 图标（`bash` 是终端，`read` / `write` / `edit` 是文件），接着是命令或「工具名 路径」，超长省略，最后是展开箭头；失败时在箭头前加 `error` 色的「失败」。悬停时文字变成 `on-surface`。点整行展开成 `tool-block`：`surface` 底、1px `outline`、12px 圆角，上面是完整的命令，下面是 `tool-output`，保留换行，最高 320px，超出滚动；被截断时最后一行写「输出超过 4 KB，已截断。完整内容在这台机器的工作日志里。」每条命令都单独列出，不合并。

**执行中。** 这次任务的最后一行：一个 22px、神态是「执行中」的这个 Bot 的头像，接着是 `on-surface-muted` 的「执行中 · 21 秒」，再接一个小的「停止」按钮。任何成员都能点。

**任务结束行。** 任务结束后，「执行中」那一行换成一个 20px 的头像加一行 `label-sm`：「完成 · 48 秒」配「完成」的神态、`on-surface-muted`；「失败 · 1 分 04 秒」配「失败」的神态、`error`；「已停止 · 12 秒」配空闲的神态、`on-surface-muted`；「失联」用 `attention`。它和最后一个气泡之间只隔 `bubble-gap`。

**提及（`mention`）。** `@名称` 是 `accent` 色、500 字重，没有底色；在墨色气泡里用 `accent-on-primary`。

**输入框（`composer`）。** 一个胶囊：`surface` 底、1px `outline`、最小高 52px，聚焦时描边换成 `accent`。左边是文字，右边是一个 36px 的墨色圆形发送按钮（向上的箭头）。文字超过一行时自动增高（最多 8 行），发送按钮留在右下角；圆角固定 24px（`3xl`），单行时和胶囊形几乎没有差别，变高时不用跟着换。回车发送，Shift + 回车换行。占位文字说明当前会发生什么：Bot 的对话里是「直接说要它做什么，不用 @」，Bot 正在执行时是「再发一条等于插话」，群聊里是「@ 一个 Bot 让它来做」。输入 `@` 弹出 Bot 列表（头像、名称、所在机器、是否在线），离线的照常可选。

**卡片（`card`）。** `surface` 底、1px `outline`、16px 圆角，没有阴影。例行任务卡片：第一行是图标、名称、触发方式的小标签和右侧的操作（启用停用的开关，旁边写「已启用 / 已停用」；立即触发；删除）；第二行是指令（`body-sm`）；第三行是一排 `label-sm` 的元信息（时间与时区、发到哪里、下次、上次与结果、累计次数）。图标：定时是时钟，webhook 是链接，启用时用 `success` 色；停用时换成暂停图标、灰色，卡片里除了操作按钮以外降到 55% 不透明度。链接和暂停两个图标已经画好，确认之前不用到页面上：只有 webhook 的卡片暂时不显示图标，停用的只变灰。

**可复制的内容（`copy-field`）。** 加机器的命令、webhook 链接、加入密钥：等宽文字放在 `surface-muted` 底里，右边一个「复制」按钮，点了之后按钮上的字变成「已复制」，2 秒后变回。webhook 链接默认显示完整地址，可以横向滚动，不截断。全站不用 toast，操作结果都在原地反馈。邀请链接下面用 `label-sm` 写明失效时间和「只能注册一个账号，离开这一页后不能再查看」，旁边一个「再生成一条」。给同事生成的重置密码链接显示在成员那一行下面，同样注明失效时间和「只显示这一次」。

**表单控件（`input`）。** 高 40px，`surface` 底、1px `outline`、10px 圆角；标签在上方（`label-md`、`on-surface-muted`），说明文字在下方（`label-sm`）；聚焦时描边换成 `accent`，出错时描边和说明文字换成 `error`。多行文本（职责说明、团队记忆）用同样的样式，团队记忆不限长度，下面显示当前大小「3.2 KB，每次任务都会整份带上」。不可更改的字段（Bot 的所在机器）直接显示成文字，不放一个禁用的输入框。选项很多的下拉（默认时区有四百多项）用可以输入筛选的选择框：上面是筛选框，下面分「常用」和「全部」两组，常用的是团队当前的、浏览器所在的、`Asia/Shanghai` 和 `UTC`。

**表格。** 放在一张 `card` 里，没有竖线，行与行之间 1px `outline`，表头是 `label-md`、`on-surface-muted`，不加底色。机器列表里「上面的 Bot」一列是 20px 头像加名称，点了进到那个 Bot。悬停整行盖 `hover`。

**弹窗（`dialog`）。** 宽 440px，24px 圆角，标题用 `headline-md`，操作按钮靠右，主操作在最右。接入模型的弹窗按 pi 给出的步骤逐步显示：提问对应一个输入框（密钥用密码框）或一组选项；授权链接是一个 `copy-field` 加「打开」按钮；设备码用 `display` 字号的等宽字居中显示。关闭弹窗就是取消登录。「更换加入密钥」这类有后果但不删除东西的操作用普通弹窗说明后果，主操作是墨色按钮，不用 `button-danger`。退出一个模型 provider 会删掉凭证，用确认删除的那种弹窗，写明这一次实际的后果：默认模型会不会被清空、哪些 Bot 正在用它的模型。

**下拉菜单（`dropdown-menu`）。** 放不常用的操作，现在只用在群聊顶栏：群聊名后面一个向下的箭头，点开是菜单，样式和选择框的浮层相同。会删除东西的菜单项用 `error` 色的字，点了之后仍然要弹窗确认。

**文档（台账、团队记忆、Bot 设置里的 Bot 记忆的只读视图）。** 按 `body-md` 渲染 Markdown，放在一张 `card` 里，右上角用 `label-sm` 写「同步于 10:06」。Bot 记忆的卡片下面有一行 `label-sm` 的说明：它由 Bot 自己维护，这里只能看；还没有内容时写「它还没有记下任何东西。」

## Do's and Don'ts

- 要：一个区域只有一个墨色实底按钮。
- 要：状态用颜色加词，词只用上面列出的那几个。
- 要：命令、路径、链接、密钥用等宽字体，并且能一键复制。
- 要：两种模式都检查一遍；文字对比度不低于 4.5:1。
- 要：每个可聚焦元素都有焦点环，每个图标按钮都有 `aria-label`，流式输出的区域加 `aria-live="polite"`。
- 不要：带色偏的灰（米色、暖白、蓝灰）。
- 不要：把 Bot 头像色用在头像和「执行中」的圆点以外的地方。
- 不要：渐变、毛玻璃、发光；阴影只给弹窗和下拉菜单。
- 不要：小于 12px 的字、负字距、全大写小标题。
- 不要：把命令输出塞进灰色气泡里；它在气泡之间，是白底描边的块。
- 不要：在例行任务页放新建或编辑的入口（PRD R-1、P-4）。
- 不要：用红色表示「已停止」「离线」「已停用」。
- 不要：toast、引导气泡、空页面上的插画。
- 不要：使用 xAI、Grok、OpenAI 的标志和专有字体，也不要照画 GrokBot 的头像：它的花、星、水滴等形状和斜着的眼睛是它的标志性图形。加新的身体形状时只用常见的几何形和运维相关的东西（齿轮、服务器、终端）。借的是版式、配色和形状的规律，不是素材；这个产品对外也不叫任何带「Grok」的名字。

## Implementation

`apps/web` 用 Tailwind 4。token 写在 `apps/web/src/index.css` 的 `@theme`，深色值放在 `@media (prefers-color-scheme: dark)` 和 `[data-theme="dark"]` 下。变量名沿用 shadcn/ui 的，这样拷进来的组件不用改类名：

| shadcn 变量 | 取自 |
|---|---|
| `--background` / `--foreground` | `background` / `on-surface` |
| `--card`、`--popover` / `--card-foreground`、`--popover-foreground` | `surface` / `on-surface` |
| `--primary` / `--primary-foreground` | `primary` / `on-primary` |
| `--secondary`、`--muted` / `--secondary-foreground` | `surface-muted` / `on-surface` |
| `--muted-foreground` | `on-surface-muted` |
| `--accent` / `--accent-foreground` | `hover` / `on-surface`（shadcn 的 accent 是悬停底色，不是这里的蓝） |
| `--destructive` | `error` |
| `--border`、`--input` | `outline` |
| `--ring` | `accent` |
| `--sidebar` / `--sidebar-foreground` | `sidebar` / `on-surface` |
| `--radius` | `rounded.md`（10px） |

shadcn 里没有的另加：`--brand`（这里的蓝 `accent`）、`--brand-container`、`--brand-on-primary`，`--success`、`--attention` 和各自的 `-container`，`--online`，`--bot-1` 到 `--bot-6`，`--font-sans`、`--font-mono`，以及弹窗的阴影 `--shadow-popover`。Bot 头像、「执行中」的圆点和弹窗淡入的关键帧也在 index.css 里。

组件在哪：

| 东西 | 文件 |
|---|---|
| 从 shadcn/ui 拷来、按这份规范改过的基础组件 | `apps/web/src/components/ui/`：button、badge（状态标签和小标签）、card、dialog、alert-dialog（删除确认）、input（输入框、多行、标签、说明）、select、switch、sheet（窄屏的侧栏抽屉） |
| 头像、状态、侧栏、顶栏、可复制的内容、接入模型的弹窗等 | `apps/web/src/components/` |
| 对话：气泡、工具调用、状态行、输入框、消息列表 | `apps/web/src/components/chat/` |
| 每个页面的界面（只接收数据和回调） | `apps/web/src/views/` |
| 设计稿：假数据、模拟 Bot 执行的假后端、组件一览 | `apps/web/src/design/`，地址 `/design` |

改了组件或 token 后，打开 `/design` 看一遍浅色和深色。

校验这份文件：`npx @google/design.md lint DESIGN.md`。

## Sources

GrokBot 的部分是照截图做的，颜色是从截图的像素上取的，不是官方公布的值，也没有读过它的样式表（x.ai 和 grok.com 从这台机器连不上）。用到的截图：

- 产品页上的两张应用示意图（侧栏、气泡、「Needs your OK」卡片、输入框）：主区域 `#fcfcfc`，Bot 的气泡 `#f4f4f3`，选中的行 `#efefee`，分隔线 `#e0e0df`，头像的六个颜色。
- flaviocopes.com《A deep dive into Grok Bot》里的实机截图（2026 年 8 月至 9 月的 macOS 应用）：侧栏 `#f7f7f7`，气泡 `#eeeeee`，「Done」标签是绿字加浅绿底，开关的蓝 `#1574ff`，居中的事件行「Created routine」，右侧的例行任务面板。
- xiaohu.ai 转载的官方产品图和深色截图：深色模式是近黑的底、深灰的块、白色的主按钮。

Codex 的部分没有可以核对的出处，是凭对这个产品的印象写的（工具调用是灰色小行、任务结束后有一行耗时）。

本规范自己定的：`surface-muted` 取了两种截图之间的 `#f2f2f2`；所有文字用的颜色（`on-surface-muted`、`accent`、`success`、`attention`、`error`）都比截图里的深，为了达到 4.5:1；深色模式除了「近黑、深灰、白按钮」以外的具体数值；Bot 头像的六种身体、竖着的眼睛和五种神态（GrokBot 只公开说过头像的动作会随空闲、工作、等待、完成而变）；整套中文字号与行高。
