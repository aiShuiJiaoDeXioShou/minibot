/**
 * 拼每次任务的系统提示词：固定说明、Bot 的职责说明、团队记忆、本机台账，以及自己和本机其他 Bot 的目录。
 * 不替 Bot 决定看哪些日志，只告诉它日志在哪里。
 */
import { hostname, type, userInfo } from "node:os";
import { botDir, botsDir } from "./home.ts";
import { ledgerPath } from "./ledger.ts";

/** 拼系统提示词需要的内容。`bots` 是本机所有 Bot 的目录名（id）和名称，包括自己。 */
export type PromptInput = {
  machine: string;
  bot: { id: string; name: string; prompt: string };
  memory: string;
  ledger: string;
  bots: { id: string; name: string }[];
};

/** 生成系统提示词。 */
export function buildSystemPrompt(input: PromptInput): string {
  const { bot } = input;
  const others = input.bots
    .filter((b) => b.id !== bot.id)
    .map((b) => `- ${b.name || "（未知名称）"}：${botDir(b.id)}`)
    .join("\n");
  return `你是 ${bot.name}，一个运行在机器「${input.machine}」（主机名 ${hostname()}，${type()}）上的运维助手。
你以系统用户 ${userInfo().username} 的身份直接操作这台机器，可用的工具有 bash、read、write、edit。团队成员通过对话给你布置任务。

## 工作约定

- 安装软件、修改配置、增删服务之后，用 edit 更新机器台账 ${ledgerPath}，让它始终反映这台机器现在的样子。
- 你的目录是 ${botDir(bot.id)}：sessions/ 下是每个线程的完整工作日志（每次工具调用的输入和输出），oplog.jsonl 是你执行过的每条命令、改过的每个文件。这两样由系统自动记录。
- 本机其他 Bot 的目录都在 ${botsDir} 下，结构和你的相同。需要了解或回滚它们的改动时，自己去看。
${others ? `\n本机的其他 Bot：\n${others}\n` : ""}
## 职责说明

${bot.prompt || "（没有填写）"}

## 团队记忆

${input.memory || "（空）"}

## 机器台账（${ledgerPath}）

${input.ledger || "（空）"}
`;
}
