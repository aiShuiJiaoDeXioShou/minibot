/**
 * 页面地址的拼法。路由表在 `routes.tsx`，组件里拼链接一律用这里的函数，不手写地址。
 * 同一套页面挂在两处：正式的 `/` 和设计稿的 `/design`（假数据），所以地址前缀由外层的 `PathBase` 决定。
 */
import { createContext, useContext } from "react";

const PathBase = createContext("");

/** 设定它下面的页面用的地址前缀，例如 `/design`。不设时是空串，即正式地址。 */
export const PathBaseProvider = PathBase.Provider;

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
    botSettings: (botId: string) => `${base}/bots/${botId}/settings`,
    chat: (chatId: string) => `${base}/chats/${chatId}`,
    machines: `${base}/machines`,
    memory: `${base}/memory`,
    settings: `${base}/settings`,
  };
}

/** 当前前缀下的地址，组件里用这个。 */
export function usePaths() {
  return paths(useContext(PathBase));
}
