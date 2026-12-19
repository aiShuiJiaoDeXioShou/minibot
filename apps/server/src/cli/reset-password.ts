/**
 * 终端命令 `minibot reset-password <邮箱>`：谁都登不上网页时（只有一个成员，或者大家都忘了密码），在 server 那台机器上
 * 给某个成员生成一条重置链接并打印出来。和网页上「生成重置链接」用的是同一个账号的 service（`features/account/account.service.ts`）。
 *
 * 直接连数据库（读 `DATABASE_URL`，和 server 一样会先执行还没执行的迁移），不需要 server 正在运行。
 * 链接里的地址用 `MINIBOT_URL`；没设时用 `http://localhost:<PORT>`，并提示按实际访问的地址替换。
 */
import { DatabaseSetupError, openDatabase } from "#core/db/client.ts";
import { createEvents } from "#core/ws/events.ts";
import { createAccountService } from "#features/account/account.service.ts";
import { createHostBotService } from "#features/bots/host-bot.service.ts";

const usage = `用法：
  minibot reset-password <邮箱>   给这个成员生成一条重置密码的链接，24 小时内有效，只能用一次

在 server 那台机器上执行，和 server 用同样的环境变量：DATABASE_URL（必填）、MINIBOT_URL（链接里的地址）、PORT。
能登录网页的话，更简单的办法是让同事在「设置」的成员列表里给你生成一条。`;

const pad = (n: number) => String(n).padStart(2, "0");

// 按这台机器的时区写成「2026-12-16 10:02」。
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * 执行 `minibot reset-password` 后面的命令，结果和出错的原因打印到终端，不抛错。
 * @param args `reset-password` 后面的参数
 * @param env 环境变量，默认是这个进程的
 * @returns 退出码：成功和打印用法是 0；参数不对、连不上数据库、没有这个邮箱的成员是 1
 */
export async function runResetPassword(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  if (args.includes("--help") || args.includes("-h") || args[0] === "help") {
    console.log(usage);
    return 0;
  }
  const [email, ...extra] = args;
  if (!email || extra.length > 0 || email.startsWith("-")) {
    console.error(usage);
    return 1;
  }
  let database: Awaited<ReturnType<typeof openDatabase>>;
  try {
    database = await openDatabase(env.DATABASE_URL);
  } catch (error) {
    // 连不上数据库是部署的问题，只打印说明；其他异常是程序的问题，连同调用栈一起打印。
    console.error(error instanceof DatabaseSetupError ? error.message : error);
    return 1;
  }
  const { db, close } = database;
  // 命令里没有网页连着，发的事件没有人收；生成重置链接也不会去建主机 Bot。
  const events = createEvents();
  const account = createAccountService({
    db,
    events,
    hostBot: createHostBotService({ db, events }),
  });
  try {
    const member = await account.memberByEmail(email);
    if (!member) {
      const all = await account.listMembers();
      console.error(
        all.length === 0
          ? `没有邮箱是 ${email} 的成员：现在还没有任何账号，打开网页创建第一个账号即可。`
          : `没有邮箱是 ${email} 的成员。现有成员的邮箱：\n${all.map((u) => `  ${u.email}`).join("\n")}`,
      );
      return 1;
    }
    const reset = await account.createReset(member.id, null);
    const configured = env.MINIBOT_URL?.trim().replace(/\/+$/, "");
    const base = configured || `http://localhost:${env.PORT?.trim() || 3000}`;
    // 成员的邮箱存的就是去掉首尾空白的小写，和按它找到这个成员时用的写法一样。
    console.log(`给 ${member.name}（${member.email}）的重置链接：

  ${base}/reset/${reset.token}

在浏览器里打开它，设好新密码后直接登录。${formatTime(reset.expiresAt)} 之前有效，只能用一次；之前生成的、还没用过的重置链接已经作废。`);
    if (!configured)
      console.log(
        `\n没有设置 MINIBOT_URL，链接里的地址是 ${base}。在别的电脑上打开时，把它换成浏览器访问 server 用的地址。`,
      );
    return 0;
  } catch (error) {
    console.error("生成重置链接失败：", error);
    return 1;
  } finally {
    await close();
  }
}
