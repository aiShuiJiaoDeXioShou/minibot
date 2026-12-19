/**
 * 连接（MCP，D5）：网页上只读，只能由 Bot 用 `mcp` 工具添加和维护；填凭证是唯一的写接口。
 */
import type { Owner } from "./skills.ts";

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
