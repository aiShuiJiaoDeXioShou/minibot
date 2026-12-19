/**
 * 机器台账 `<数据目录>/ledger.md`：这台机器现在是什么样。runner 首次启动时生成初稿，之后由 Bot 自己维护，
 * runner 只负责读出来放进提示词、在内容变化时上报给 server。
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, hostname, release, totalmem, type } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { dataDir } from "./home.ts";

/** 台账文件的路径。 */
export const ledgerPath = join(dataDir, "ledger.md");

const COMMANDS = [
  "bash",
  "git",
  "curl",
  "docker",
  "systemctl",
  "crontab",
  "nginx",
  "python3",
  "node",
  "psql",
  "mysql",
  "redis-cli",
];

const run = promisify(execFile);

/** 读台账全文。文件不存在时返回空字符串。 */
export function readLedger(): Promise<string> {
  return readFile(ledgerPath, "utf8").catch(() => "");
}

/** 台账不存在时生成初稿：系统、CPU、内存、磁盘、常用命令是否安装。已存在时不动。 */
export async function ensureLedger() {
  if (await readLedger()) return;
  const disk = await run("df", ["-h"]).then(
    (r) => r.stdout.trim(),
    () => "（读取失败）",
  );
  // command -v 是 shell 内置命令，只能经 sh 执行；每个命令一行，找到的才输出。
  const script = COMMANDS.map((c) => `command -v ${c} >/dev/null 2>&1 && echo ${c}`).join("; ");
  const found = await run("sh", ["-c", `${script}; true`]).then(
    (r) => r.stdout.split("\n").filter(Boolean),
    (): string[] => [],
  );
  const cpu = cpus();
  const text = `# 机器台账

这台机器现在是什么样。安装软件、改配置之后更新这份文件。

## 系统

- 主机名：${hostname()}
- 系统：${type()} ${release()}（${arch()}）
- CPU：${cpu[0]?.model ?? "未知"} × ${cpu.length}
- 内存：${(totalmem() / 2 ** 30).toFixed(1)} GB

## 磁盘

\`\`\`text
${disk}
\`\`\`

## 常用命令

- 已安装：${found.join("、") || "无"}
- 未安装：${COMMANDS.filter((c) => !found.includes(c)).join("、") || "无"}

## 服务与配置

（还没有记录）
`;
  await mkdir(dataDir, { recursive: true });
  await writeFile(ledgerPath, text);
}
