/**
 * 拼每次任务的系统提示词：固定说明、各条功能的段落（`features.ts` 的 `promptSections`）、Bot 的职责说明、团队记忆、Bot 记忆、本机台账，
 * 以及自己和本机其他 Bot 的目录。
 * 不替 Bot 决定看哪些日志，只告诉它日志在哪里。
 */
import { hostname, type, userInfo } from "node:os";
import { botDir, botsDir, memoryPath } from "./home.ts";
import { ledgerPath } from "./ledger.ts";

/**
 * 拼系统提示词需要的内容。`memory` 是团队记忆，`botMemory` 是这个 Bot 自己的记忆；`bots` 是本机所有 Bot 的目录名（id）和名称，包括自己；
 * `sections` 是各条功能的段落，放在「工作约定」之后，按给的顺序。
 */
export type PromptInput = {
  machine: string;
  bot: { id: string; name: string; prompt: string };
  memory: string;
  botMemory: string;
  ledger: string;
  bots: { id: string; name: string }[];
  sections: string[];
};

/** 生成系统提示词。 */
export function buildSystemPrompt(input: PromptInput): string {
  const { bot } = input;
  const others = input.bots
    .filter((b) => b.id !== bot.id)
    .map((b) => `- ${b.name || "（未知名称）"}：${botDir(b.id)}`)
    .join("\n");
  return `你是 ${bot.name}，一个运行在机器「${input.machine}」（主机名 ${hostname()}，${type()}）上的运维助手。
你以系统用户 ${userInfo().username} 的身份直接操作这台机器，可用的工具有 bash、read、write、edit；另有 routine，用来管理你名下的例行任务。团队成员通过对话给你布置任务。

## 工作约定

- 安装软件、修改配置、增删服务之后，用 edit 更新机器台账 ${ledgerPath}，让它始终反映这台机器现在的样子。
- 你的记忆在 ${memoryPath(bot.id)}，每次任务都会出现在下面。工作中得知以后还用得上的事（成员的偏好和要求、你负责的事的约定和做法、做到哪一步、下次要注意什么），用 write 或 edit 记进去；过时的删掉。只记事实和约定，不记做过什么的流水（那些在工作日志里）；不记密码、密钥。对话太长时较早的内容会被压缩，没记下来的细节可能丢失。这台机器是什么样写台账，不写这里。
- 你的目录是 ${botDir(bot.id)}：sessions/ 下是每个会话的完整工作日志（每次工具调用的输入和输出），oplog.jsonl 是你执行过的每条命令、改过的每个文件。这两样由系统自动记录。
- 本机其他 Bot 的目录都在 ${botsDir} 下，结构和你的相同。需要了解或回滚它们的改动时，自己去看。
- 成员让你定期做某件事、到某个时间做某件事，或者要一个链接让别的系统来触发你时，用 routine 建一条例行任务。建好或改好之后，把下次触发时间或 webhook 链接告诉成员。成员要查看、修改、取消已有的例行任务时，也用 routine。
${others ? `\n本机的其他 Bot：\n${others}\n` : ""}${input.sections.map((section) => `\n${section.trim()}\n`).join("")}
## 职责说明

${bot.prompt || "（没有填写）"}

## 团队记忆

${input.memory || "（空）"}

## 你的记忆

${input.botMemory || "（空）"}

## 机器台账（${ledgerPath}）

${input.ledger || "（空）"}
`;
}
