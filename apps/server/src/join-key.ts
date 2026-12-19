/**
 * 现在生效的加入密钥（PRD D-5）和更换它。数据库 `settings.join_key` 里存着一把；设了环境变量 `MINIBOT_JOIN_KEY` 时它盖过数据库里的，
 * 这时不能在网页上更换（改了数据库也不会生效，会让人以为换掉了）。
 *
 * 加入密钥只用于新机器第一次加入（`machine-auth.ts`），已经加入的机器用各自的机器凭证连接。所以更换只影响之后加入的新机器：
 * 握手鉴权每次有新机器加入时读一次 `current()`；已经加入的机器（连着的和没连着的）都不受影响。主机 runner 不用它。
 */
import { randomBytes } from "node:crypto";
import type { Db } from "#core/db/client.ts";
import { settings } from "#core/db/schema/index.ts";

/** 现在生效的加入密钥。 */
export type JoinKey = {
  /** 现在生效的那一把。 */
  current(): string;
  /** 来自环境变量 `MINIBOT_JOIN_KEY`，不能更换。 */
  fromEnv: boolean;
  /**
   * 生成一把新的存进数据库并立刻生效。几次同时调用时按先后执行，最后生效的是最后写进数据库的那一把。
   * @returns 新的加入密钥
   * @throws `fromEnv` 为真时抛 `Error`，不改数据库
   */
  rotate(): Promise<string>;
};

/** 生成一把加入密钥：32 个十六进制字符。 */
export const newJoinKey = (): string => randomBytes(16).toString("hex");

/**
 * @param keys.stored 启动时从数据库读到的那一把（`loadSettings`）
 * @param keys.env 环境变量 `MINIBOT_JOIN_KEY` 的值，没设时是 `undefined`
 */
export function createJoinKey(db: Db, keys: { stored: string; env?: string | undefined }): JoinKey {
  let key = keys.env ?? keys.stored;
  const fromEnv = keys.env !== undefined;
  let turn: Promise<unknown> = Promise.resolve();
  return {
    current: () => key,
    fromEnv,
    rotate() {
      const result = turn.then(async () => {
        if (fromEnv) throw new Error("加入密钥来自环境变量 MINIBOT_JOIN_KEY，不能在网页上更换");
        const next = newJoinKey();
        await db.update(settings).set({ joinKey: next });
        key = next;
        return next;
      });
      turn = result.catch(() => {});
      return result;
    },
  };
}
