# apps/web

React 19、Vite、TanStack Query、react-router、Tailwind 4。有哪些页面以 [PRD](../../docs/prd/v1-prd.md) 4.8 节为准，长什么样、怎么措辞以 [DESIGN.md](../../DESIGN.md) 为准。通用规则见根目录的 [AGENTS.md](../../AGENTS.md)。

## 目录

- `src/main.tsx`：入口，挂上请求缓存和路由。
- `src/routes.tsx`：路由表。新页面在这里登记。组件里拼链接用 `lib/paths.ts`，不手写地址；设计稿的地址在 `design/app.tsx`，和正式地址一一对应。
- `src/pages/`：一个页面一个文件。只取数据（TanStack Query）、处理跳转，界面交给 `views/`。 `gate.tsx` 按登录状态分流（首次访问、登录页、正常页面），`shell.tsx` 是外框和侧栏。
- `src/views/`：每个页面的界面，只接收数据和回调，不取数据。正式页面和设计稿共用。
- `src/design/`：设计稿，地址 `/design`。假数据（`fixtures.ts`）、模拟 Bot 执行的假后端（`store.ts`）、组件一览（`gallery.tsx`）。正式页面不引用这里的代码。改了组件、token 或界面后，在 `/design` 里看一遍浅色和深色。
- `src/components/`：多个页面共用的组件。`src/components/ui/` 放从 shadcn/ui 拷进来的组件，`src/components/chat/` 放对话的零件。
- `src/components/bot-avatar.tsx`：Bot 头像（插画，不是图标，和 `icon.tsx`、`logo.tsx` 一样允许写 `<svg>`）。
- `src/components/icon.tsx`、`icon-glyphs.ts`：图标组件和全部图形。
- `src/components/logo.tsx`：logo 图形（小写 m 加一个圆点），用法见 DESIGN.md 的 Logo 一节。
- `src/lib/`：不含界面的代码。
  - `api.ts`：唯一发 HTTP 请求的地方。接口用 `@minibot/protocol/api` 里 `Api` 的键指定，如 `api("PATCH /api/bots/:id", { params, body })`，参数和响应的类型由键推出；出错抛 `ApiFailure`（状态码加一句可以直接显示的中文）。
  - `keys.ts`：全部查询键。`queries/`：一类资源一个文件，查询用 `queryOptions`，修改是 `useXxx()`，成功后改缓存或作废相关的键。
  - `/ws` 分三层：`socket.ts` 是会重连的连接；`events.ts` 是「事件怎么改缓存」的纯函数；`live.ts` 把两者接到 QueryClient。新事件的处理加在 `events.ts` 并写测试。
  - 对话：消息缓存的结构和纯函数在 `messages.ts`，对话页和群聊页共用 `use-conversation.ts`。流式增量按帧合并、重取期间的事件重新用一遍，这两处特别处理写在 `live.ts` 开头的注释里，改之前先读。
  - 要被 `node --test` 跑到的模块不能依赖 React。导入的写法和别处一样：同目录用 `./`，跨目录用 `#` 别名，`node --test` 也认。
- `src/index.css`：设计 token，取值来自 DESIGN.md。

## 反复出现的错误

- **写死颜色、字号、圆角。** 只用 `index.css` 里的 token：`bg-background`、`text-muted-foreground`、`text-body-md`、`rounded-md`、`max-w-content`。不写十六进制色值，不写 `text-[13px]` 这样的任意值。Tailwind 自带的调色板已经去掉，`bg-blue-500` 不会生成任何样式。
- **把 `accent` 当成蓝色。** 这里沿用 shadcn 的变量名：`accent` 是悬停时的底色，DESIGN.md 里的蓝色叫 `brand`。
- **为深色模式写 `dark:` 分支。** token 会跟着系统和 `data-theme` 自动切换，组件里用 token 就够了。
- **DESIGN.md 改了，`index.css` 没改。** 两边的取值必须一致，以 DESIGN.md 为准。
- **用 `useState` 加 `useEffect` 取服务端数据。** 服务端数据放 TanStack Query，请求都经过 `lib/api.ts` 的 `api()`，不在组件里直接调 `fetch`。
- **用 `useEffect` 做能在渲染时算出来的事。** `useEffect` 只用来和 React 之外的东西同步：WebSocket、定时器、DOM。由 props 或 state 算得出来的值不另存一份 state，用户操作引起的事写在事件处理函数里。
- **列表的 `key` 用下标。** 用 server 给的 id。
- **在 web 里重新定义一遍消息类型。** runner、server、web 共用的类型从 `@minibot/protocol` 取。
- **自己写一个 shadcn 已有的组件，或者在使用的地方覆盖它的样式。** 先把组件拷进 `components/ui/`，按 DESIGN.md 的 Components 一节改一次，之后各处直接用。
- **修改类的操作没有反馈，或者弹窗先关了。** view 里修改类的回调返回 Promise，用 `lib/use-action.ts` 的 `useAction` 在原地显示进行中和失败的原因；弹窗等结果出来再关。每个页面都要有加载中、出错（显示 server 给的原因和「重试」）、空状态。
- **把名称拼进中文句子时手写空格。** 用 `lib/spacing.ts` 的 `zh` 模板标签，它只在名称挨着中文的那一端是英文或数字时补空格。
- **界面文字用词不统一。** 按 DESIGN.md 的用词表：Bot、机器、对话、任务、例行任务。状态只用它列出的那几个词。不用 toast，不用 emoji，图标按钮必须有 `aria-label`。
- **在页面里直接写 `<svg>`，或者装一个图标库。** 图标是自己画的，统一用 `<Icon name="…" />`。没有合适的图标时，按 [minibot-icons](../../.agents/skills/minibot-icons/SKILL.md) 画一个加进 `icon-glyphs.ts`。lint 会拦住别处的 `<svg>`。
- **跨目录用相对路径引用。** `src` 里同一目录用 `./`，跨目录用 `#` 别名（定义在 `package.json` 的 `imports` 里），都带扩展名：`import { api } from "#lib/api.ts"`。lint 会拦住 `../`。
