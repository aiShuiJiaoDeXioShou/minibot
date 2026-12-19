/**
 * 全团队的设置：默认模型、默认时区、加机器用的加入密钥和 server 地址。
 */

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

/** `PATCH /api/settings` 的请求体，只写要改的字段。 */
export type UpdateSettingsBody = { defaultModel?: string; timezone?: string };
