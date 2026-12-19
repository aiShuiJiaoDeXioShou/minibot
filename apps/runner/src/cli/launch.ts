/**
 * runner 有两种启动方式，跑的是同一份 `main.ts`，区别只有命令行从第几个词开始是 runner 自己的参数：
 * - `minibot runner …`：Node 运行发布包的入口，第三个词是子命令 `runner`；
 * - `minibot-runner …`：入口是 `bin.ts`，没有子命令。发布时用 `bun build --compile` 编译成可执行文件。
 *
 * 这里记下是哪一种，解析参数和注册服务时都从这里取，别处不直接读 `process.argv`。
 */
let standalone = false;

/** 声明入口是 `bin.ts`。`bin.ts` 在加载 `main.ts` 之前调用。 */
export function markStandalone() {
  standalone = true;
}

/** 命令行里 runner 自己的参数。 */
export const runnerArgs = () => process.argv.slice(standalone ? 2 : 3);

/**
 * 当前进程是不是编译出的可执行文件。运行时是 Bun 就算：Bun 只用来运行它，开发和发布包都用 Node（PRD 6.1）。
 * 读的是 `process.versions`，在 Node 上是 `undefined`，不是 Bun 专有的接口。
 */
export const isExecutable = () => standalone && process.versions.bun !== undefined;

/**
 * 再启动一个同样的 runner 所用的命令，不含 runner 自己的参数。
 * 可执行文件就是它自己（这时 `process.argv[1]` 是它内部的虚拟路径，不能用）；用 Node 运行时是 Node 加入口文件。
 */
export function runnerCommand(): string[] {
  if (isExecutable()) return [process.execPath];
  // 用 Node 运行入口文件时，argv[1] 一定是这个文件的路径。
  const script = [process.execPath, process.argv[1]!];
  return standalone ? script : [...script, "runner"];
}
