/** 路由表：全站有哪些页面、地址是什么，只在这一个文件里定义（页面结构见 PRD 4.8 节）。 */
import { lazy, Suspense } from "react";
import { createBrowserRouter } from "react-router";
import { AppShell } from "@/components/app-shell.tsx";
import { BotPage } from "@/pages/bot.tsx";
import { ChatPage } from "@/pages/chat.tsx";
import { HomePage } from "@/pages/home.tsx";
import { MachinesPage } from "@/pages/machines.tsx";
import { MemoryPage } from "@/pages/memory.tsx";
import { SettingsPage } from "@/pages/settings.tsx";

// 设计稿的代码和假数据单独打包，打开 /design 时才加载。它下面的地址在 design/app.tsx 里，和正式地址一一对应。
const DesignApp = lazy(() => import("@/design/app.tsx"));

/** 全站的路由。地址里的 `botId`、`chatId` 是 server 给的 id，不是名称（名称可以改）。 */
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "bots/:botId", element: <BotPage /> },
      { path: "chats/:chatId", element: <ChatPage /> },
      { path: "machines", element: <MachinesPage /> },
      { path: "memory", element: <MemoryPage /> },
      { path: "settings", element: <SettingsPage /> },
    ],
  },
  {
    path: "design/*",
    element: (
      <Suspense>
        <DesignApp />
      </Suspense>
    ),
  },
]);
