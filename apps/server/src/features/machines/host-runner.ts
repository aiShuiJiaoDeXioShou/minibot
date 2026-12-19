/**
 * 主机 runner 的启动参数和环境变量（PRD D-8、M-2）。`main.ts` 用同一个 Node、同一个入口文件把它起成子进程，
 * 它上面的 Bot 执行的命令会继承它的环境，所以 server 自己的密钥不能原样传下去：
 * 数据库地址、被 pi 当成模型凭证的环境变量、以及会让子进程重新读一遍 `.env` 的 `--env-file` 参数都要去掉。
 * 其余的环境（`PATH`、`HOME`、`MINIBOT_HOME`、语言设置、代理……）照常继承，Bot 执行命令要用。
 *
 * 这只是不把密钥直接放进 Bot 的环境。主机上 server 和 Bot 是同一个系统用户：`<数据目录>/pi/auth.json`、
 * 开发时的 `.env`、Linux 上 server 进程的 `/proc/<pid>/environ`，Bot 执行的命令都读得到。
 */

// 这两个参数后面跟着一个值：写成 `--env-file=.env` 是一个参数，写成 `--env-file .env` 是两个。
const ENV_FILE_FLAGS = ["--env-file", "--env-file-if-exists"];

/**
 * 主机 runner 的 Node 参数：从 server 自己的参数里去掉 `--watch*`（否则子进程也监视文件，和父进程各自重启）
 * 和 `--env-file*`（否则子进程把 `.env` 里的密钥又读进自己的环境）。
 * @param execArgv server 进程的 `process.execArgv`
 */
export function hostRunnerExecArgv(execArgv: readonly string[]): string[] {
  const kept: string[] = [];
  for (let i = 0; i < execArgv.length; i++) {
    const arg = execArgv[i]!;
    if (arg.startsWith("--watch")) continue;
    if (ENV_FILE_FLAGS.includes(arg)) {
      i++;
      continue;
    }
    if (ENV_FILE_FLAGS.some((flag) => arg.startsWith(`${flag}=`))) continue;
    kept.push(arg);
  }
  return kept;
}

/**
 * 主机 runner 的环境变量：server 的环境去掉 `DATABASE_URL` 和模型凭证。
 * @param env server 进程的环境变量
 * @param credentials 被 pi 当成模型凭证的变量名，来自 `core/llm/llm.ts` 的 `credentialEnvNames`
 * @returns 一份新的对象，不改 `env`
 */
export function hostRunnerEnv(
  env: NodeJS.ProcessEnv,
  credentials: Iterable<string>,
): NodeJS.ProcessEnv {
  const hidden = new Set(["DATABASE_URL", ...credentials]);
  return Object.fromEntries(Object.entries(env).filter(([name]) => !hidden.has(name)));
}
