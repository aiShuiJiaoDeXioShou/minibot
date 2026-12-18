/**
 * runner 在本机的数据目录：`MINIBOT_HOME`，默认 `~/.minibot`。机器 id 存在 `machine.json`，
 * 每个 Bot 的东西在 `bots/<botId>/`（会话、操作日志、`bot.json` 里的名称、取用过的它自己的技能 `skills/<name>/`），
 * 取用过的团队共享的技能在 `skills/<name>/`。目录用 id 不用名称，
 * Bot 改名后旧日志还在原处。成员发来的附件在 `attachments/<messageId>/`，同一条消息 @ 了几个 Bot 时它们共用。
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** 数据目录。测试和同机起多个 runner 时用环境变量 `MINIBOT_HOME` 隔开。 */
export const dataDir = process.env.MINIBOT_HOME ?? join(homedir(), ".minibot");

/** 所有 Bot 目录的上一级。 */
export const botsDir = join(dataDir, "bots");

/** 某个 Bot 的目录。调用方先用 `isSafeId` 检查过 id。 */
export const botDir = (botId: string) => join(botsDir, botId);

/** id 会拼进文件路径，只允许字母、数字、`-` 和 `_`，防止 `..` 之类的路径。 */
export const isSafeId = (id: string) => /^[\w-]{1,100}$/.test(id);

/**
 * 读取本机的机器 id，第一次运行时生成并写入 `machine.json`。
 * @throws 数据目录不可写时抛出文件系统错误
 */
export async function loadMachineId(): Promise<string> {
  const file = join(dataDir, "machine.json");
  try {
    return JSON.parse(await readFile(file, "utf8")).id;
  } catch {
    // 文件不存在或内容坏了，重新生成。内容坏了意味着这台机器在 server 上会变成一台新机器。
    const id = randomUUID();
    await mkdir(dataDir, { recursive: true });
    await writeFile(file, JSON.stringify({ id }));
    return id;
  }
}

/**
 * 某个 Bot 自己的一条技能取用到机器上的目录（D4）：`bots/<botId>/skills/<name>/`。只是缓存，每次取用时按 server 上的重新写。
 * 调用方先确认 `name` 符合技能名的规则（小写字母、数字和 `-`）。
 */
export const skillDir = (botId: string, name: string) => join(botDir(botId), "skills", name);

/** 团队共享的一条技能取用到机器上的目录（D4）：`skills/<name>/`，这台机器上的 Bot 共用。其余同 `skillDir`。 */
export const teamSkillDir = (name: string) => join(dataDir, "skills", name);

/** 一条消息的附件下载到机器上的目录（D7）：`attachments/<messageId>/`。调用方先用 `isSafeId` 检查过 id。 */
export const attachmentDir = (messageId: string) => join(dataDir, "attachments", messageId);

/** 某个 Bot 的记忆文件 `bots/<botId>/memory.md`，由 Bot 自己用 `write`、`edit` 维护；和 server 上主本的同步在 `memory.ts`。 */
export const memoryPath = (botId: string) => join(botDir(botId), "memory.md");

/** 记下 Bot 的名称，供本机其他 Bot 从目录名对应到名称。 */
export async function saveBotName(botId: string, name: string) {
  await mkdir(botDir(botId), { recursive: true });
  await writeFile(join(botDir(botId), "bot.json"), JSON.stringify({ name }));
}

/** 本机执行过任务的所有 Bot：id 和名称。读不到 `bot.json` 的名称为空。 */
export async function listBots(): Promise<{ id: string; name: string }[]> {
  const ids = await readdir(botsDir).catch(() => []);
  return Promise.all(
    ids.map(async (id) => {
      const text = await readFile(join(botsDir, id, "bot.json"), "utf8").catch(() => "{}");
      return { id, name: String(JSON.parse(text).name ?? "") };
    }),
  );
}
