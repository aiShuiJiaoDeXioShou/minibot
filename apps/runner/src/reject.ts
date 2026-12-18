/**
 * runner 被 server 拒绝、或者还没法连接时，打印给机器上的人看的下一步该怎么做。原因的原文来自 `@minibot/protocol` 的 `REJECT_REASON`，
 * server 把它写在关闭帧里；这里按原因补一句说明，不认识的原因（协议版本不同、同一台机器有了新连接）不补。
 */
import { REJECT_REASON } from "@minibot/protocol";

/**
 * 被拒绝之后的说明。
 * @param reason 关闭帧里的原因
 * @param file 存机器 id 和机器凭证的文件（`home.ts` 的 `machineFile`）
 * @returns 要打印的一段话；这个原因不需要补充说明时是 `undefined`
 */
export function rejectHint(reason: string, file: string): string | undefined {
  switch (reason) {
    case REJECT_REASON.joinKey:
      return "加入密钥在网页的「设置」里查看，用 --key 或环境变量 MINIBOT_JOIN_KEY 给出；装成服务的，带上新的 --key 再运行一次 --install-service。";
    case REJECT_REASON.credential:
    case REJECT_REASON.unknown:
    case REJECT_REASON.removed:
      return `这台机器的机器 id 和机器凭证存在 ${file}，它们在 server 上已经不能用了。要让这台机器重新加入：删掉这个文件，再用加入密钥启动 runner，它会作为一台新机器加入，原来的 Bot 不会跟过来；网页的「机器」里如果还留着原来那台，请把它移除。`;
    case REJECT_REASON.taken:
      return `server 上已经有一台用这个机器 id 的机器，这个 runner 没有它的机器凭证。如果这台机器以前加入过：把当时的 ${file} 放回来，不用加入密钥启动。否则删掉 ${file}（有的话）再用加入密钥启动，它会换一个新的机器 id、作为一台新机器加入。`;
    case REJECT_REASON.notHost:
      return "--host 只给 server 自己拉起的主机 runner 用。在别的机器上去掉 --host 再启动。";
    default:
      return undefined;
  }
}

/**
 * 没有机器凭证、也没有给加入密钥时的说明：这台机器还没有加入过（或者凭证文件丢了），只能用加入密钥作为一台新机器加入。
 * @param file 同 `rejectHint`
 */
export const missingKeyHint = (file: string): string =>
  `这台机器还没有加入 server（${file} 不存在或里面没有机器凭证），第一次连接要用加入密钥：--key 加入密钥，或者环境变量 MINIBOT_JOIN_KEY。加入密钥在网页的「设置」里查看。如果这台机器以前加入过、凭证文件丢了（重装系统、删了数据目录），它会作为一台新机器加入，原来那台请在网页的「机器」里移除。`;
