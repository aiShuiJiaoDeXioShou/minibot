/**
 * 页面地址的拼法。路由表在 `routes.tsx`，组件里拼链接一律用这里的函数，不手写地址。
 * 同一套页面挂在两处：正式的 `/` 和设计稿的 `/design`（假数据），所以地址前缀由外层的 `PathBase` 决定。
 */
import { createContext, useContext } from "react";

const PathBase = createContext("");

/** 设定它下面的页面用的地址前缀，例如 `/design`。不设时是空串，即正式地址。 */
export const PathBaseProvider = PathBase.Provider;

/** 看板的五个标签（D6）：概况、记忆、技能、连接、成果。 */
export type BoardTab = "overview" | "memory" | "skills" | "connections" | "deliverables";

/** 按前缀拼出全站的地址。 */
export function paths(base: string) {
  return {
    home: base || "/",
    setup: `${base}/setup`,
    login: `${base}/login`,
    invite: (token: string) => `${base}/invite/${token}`,
    reset: (token: string) => `${base}/reset/${token}`,
    bot: (botId: string) => `${base}/bots/${botId}`,
    botRoutines: (botId: string) => `${base}/bots/${botId}/routines`,
    botDeliverables: (botId: string) => `${base}/bots/${botId}/deliverables`,
    botSettings: (botId: string) => `${base}/bots/${botId}/settings`,
    chat: (chatId: string) => `${base}/chats/${chatId}`,
    machines: `${base}/machines`,
    /** 看板的某个标签；「概况」是 `/board` 本身。 */
    board: (tab: BoardTab = "overview") =>
      tab === "overview" ? `${base}/board` : `${base}/board/${tab}`,
    settings: `${base}/settings`,
  };
}

/** 当前前缀下的地址，组件里用这个。 */
export function usePaths() {
  return paths(useContext(PathBase));
}
