/**
 * 请求缓存（TanStack Query）里每类数据的键，全站只在这里定。取数据（`lib/queries/`）和 `/ws` 事件改缓存
 * （`lib/events.ts`）用的是同一组键，所以事件到了能找到对应的缓存。
 */

/** 每类数据的缓存键。带参数的是函数：一个对话的消息、一个 Bot 的例行任务、一条邀请、一条重置链接各有自己的键。 */
export const keys = {
  session: ["session"],
  members: ["members"],
  machines: ["machines"],
  bots: ["bots"],
  chats: ["chats"],
  memory: ["memory"],
  settings: ["settings"],
  providers: ["providers"],
  /** 成果（D2）：全团队的列表；每个 Bot 的列表在它下面，`changed: deliverables` 一次作废两种。 */
  deliverables: ["deliverables"],
  /** 技能（D4）：列表；一条的详情、一个文件的内容在它下面。 */
  skills: ["skills"],
  /** 连接（D5）。 */
  connections: ["connections"],
  /** 看板「概况」（D6）。 */
  overview: ["overview"],
  invite: (token: string) => ["invite", token],
  reset: (token: string) => ["reset", token],
  chatImpact: (chatId: string) => ["chatImpact", chatId],
  routines: (botId: string) => ["routines", botId],
  messages: (chatId: string) => ["messages", chatId],
  botDeliverables: (botId: string) => ["deliverables", "bot", botId],
  /** 文件一共占多大（D2）：放在成果下面，`changed: deliverables` 时一起重新取。 */
  fileUsage: ["deliverables", "usage"],
  /** 一个文件按文字预览时的内容（D2、D7）。文件的内容不会变。 */
  fileText: (fileId: string) => ["files", fileId, "text"],
  skill: (id: string) => ["skills", id],
  skillFile: (id: string, path: string) => ["skills", id, "file", path],
} as const;
