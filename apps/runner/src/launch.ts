/**
 * runner 有两种启动方式，跑的是同一份 `main.ts`，区别只有命令行从第几个词开始是 runner 自己的参数：
 * - `minibot runner …`：Node 运行发布包的入口，第三个词是子命令 `runner`；
 * - `minibot-runner …`：入口是 `bin.ts`，没有子命令。发布时用 `bun build --compile` 编译成可执行文件。
 *
 * 这里记下是哪一种，解析参数时从这里取，别处不直接读 `process.argv`。
 */
let standalone = false;

/** 声明入口是 `bin.ts`。`bin.ts` 在加载 `main.ts` 之前调用。 */
export function markStandalone() {
  standalone = true;
}

/** 命令行里 runner 自己的参数。 */
export const runnerArgs = () => process.argv.slice(standalone ? 2 : 3);
