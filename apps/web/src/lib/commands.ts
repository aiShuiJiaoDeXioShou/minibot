/** 加机器的命令（PRD D-5）。 */

/** 加机器的两种命令，都已经带上 server 地址和加入密钥。 */
export type AddCommands = {
  /** 下载单个可执行文件 minibot-runner，机器上不用装 Node。 */
  binary: string;
  /** 已经装了 Node 的机器用 npm 装。 */
  npm: string;
};

/**
 * 拼出加机器的命令。
 * @param serverUrl 机器连 server 用的地址，不带结尾的 `/`（设置里的 `serverUrl`）
 * @param joinKey 加入密钥
 */
export function addMachineCommands(serverUrl: string, joinKey: string): AddCommands {
  const args = `  --server ${serverUrl} \\\n  --key ${joinKey} \\\n  --install-service`;
  return {
    binary: `minibot-runner \\\n${args}`,
    npm: `npm i -g @linghe/minibot\nminibot runner \\\n${args}`,
  };
}
