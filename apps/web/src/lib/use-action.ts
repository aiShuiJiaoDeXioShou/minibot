/**
 * 一次用户操作（保存、新建、删除）的进行中和结果。全站不用 toast，操作的结果都在原地显示（DESIGN.md「可复制的内容」一条），
 * 所以每个会请求 server 的按钮旁边都要有这三样：进行中、失败的原因、做完了。
 */
import { useState } from "react";
import { errorText } from "./errors.ts";

type ActionState = { pending: boolean; done: boolean; error?: string };

const IDLE: ActionState = { pending: false, done: false };

/**
 * 包住一个操作，记下它的状态。
 * @param action 要做的事。返回 Promise 时等它结束；抛出的错误（或被拒绝的 Promise）的 `message` 会作为失败原因显示
 * @returns `run` 执行操作并返回是否成功，自己不抛错；`pending` 是正在执行；`error` 是上一次失败的原因；
 *   `done` 是上一次成功了；`reset` 清掉结果（例如用户又改了表单）
 */
export function useAction<Args extends unknown[]>(
  action: (...args: Args) => Promise<unknown> | void,
) {
  const [state, setState] = useState(IDLE);
  const run = async (...args: Args): Promise<boolean> => {
    setState({ pending: true, done: false });
    try {
      await action(...args);
      setState({ pending: false, done: true });
      return true;
    } catch (error) {
      setState({ pending: false, done: false, error: errorText(error) });
      return false;
    }
  };
  return { ...state, run, reset: () => setState(IDLE) };
}
