/**
 * 现在生效的加入密钥（PRD D-5）和更换它。数据库 `settings.join_key` 里存着一把；设了环境变量 `MINIBOT_JOIN_KEY` 时它盖过数据库里的，
 * 这时不能在网页上更换（改了数据库也不会生效，会让人以为换掉了）。
 *
 * 加入密钥只用于新机器第一次加入（`features/machines/machine-auth.service.ts`），已经加入的机器用各自的机器凭证连接。
 * 所以更换只影响之后加入的新机器：握手鉴权每次有新机器加入时读一次 `current()`；已经加入的机器（连着的和没连着的）都不受影响。
 * 主机 runner 不用它。
 *
 * 启动时要先从数据库读出存着的那一把（`settings.service.ts` 的 `loadSettings`）才能建，所以由 `main.ts`（测试是 `testDeps`）建好交给装配。
 */
import { randomBytes } from "node:crypto";
import type { Db } from "#core/db/client.ts";
import { AppError } from "#core/errors.ts";
import { updateJoinKey } from "./settings.repository.ts";

/** 生成一把加入密钥：32 个十六进制字符。主机加入密钥也用它生成。 */
export const newJoinKey = (): string => randomBytes(16).toString("hex");

/** 现在生效的加入密钥，见 `createJoinKeyService`。 */
export type JoinKeyService = ReturnType<typeof createJoinKeyService>;

/** 加入密钥来自环境变量时，想在网页上更换它得到的原因。 */
export const JOIN_KEY_FROM_ENV =
  "加入密钥来自环境变量 MINIBOT_JOIN_KEY，不能在网页上更换。要换，改 server 的环境变量后重启 server";

/**
 * 创建加入密钥这一层。一个 server 进程只建一个。
 * @param deps.stored 启动时从数据库读到的那一把（`loadSettings`）
 * @param deps.env 环境变量 `MINIBOT_JOIN_KEY` 的值，没设时是 `undefined`
 */
export function createJoinKeyService(deps: { db: Db; stored: string; env?: string | undefined }) {
  const { db, env } = deps;
  let key = env ?? deps.stored;
  const fromEnv = env !== undefined;
  let turn: Promise<unknown> = Promise.resolve();
  return {
    /** 现在生效的那一把。 */
    current: (): string => key,

    /** 来自环境变量 `MINIBOT_JOIN_KEY`，不能更换。 */
    fromEnv,

    /**
     * 生成一把新的存进数据库并立刻生效。几次同时调用时按先后执行，最后生效的是最后写进数据库的那一把。
     * @returns 新的加入密钥
     * @throws `fromEnv` 为真时抛 `AppError("conflict", …)`，不改数据库
     */
    rotate(): Promise<string> {
      const result = turn.then(async () => {
        if (fromEnv) throw new AppError("conflict", JOIN_KEY_FROM_ENV);
        const next = newJoinKey();
        await updateJoinKey(db, next);
        key = next;
        return next;
      });
      // 排在后面的只等这一次结束，不管它成功没有；失败由调用方从 `result` 拿到。
      turn = result.catch(() => {});
      return result;
    },
  };
}
