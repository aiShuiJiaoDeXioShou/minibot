/**
 * 把接入模型的过程（`model-login.ts`）接到 server 上：发起走 HTTP，之后的每一步从 `/ws` 的 `login` 事件来，
 * 回答和取消经 `/ws` 发回去。给 `ModelLoginDialog` 用，设置页和首次访问流程共用。
 */
import type { AuthMethod, Provider } from "@minibot/protocol/api";
import { useEffect, useRef, useState } from "react";
import { api } from "#lib/api.ts";
import { errorText } from "#lib/errors.ts";
import { randomId } from "#lib/id.ts";
import { sendToServer, subscribeLive } from "#lib/live/live.ts";
import {
  beginLogin,
  isFinished,
  loginAnswered,
  loginEvent,
  type LoginFlow,
  loginFailed,
} from "./model-login.ts";

const DISCONNECTED = "和 server 的连接断了，这次接入没有完成。点「重试」重新开始。";

/**
 * 一次只进行一个接入。
 * @param providers provider 列表，用来找出正在接入的那一个
 * @returns `provider` 和 `step` 直接交给 `ModelLoginDialog`（没有在接入时都是 `undefined`）；
 *   `start` 发起对某个 provider 的接入；`answer` 回答当前这一步；`retry` 出错后用同一种方式重新发起；
 *   `close` 关弹窗，接入还没结束时等于取消
 */
export function useModelLogin(providers: readonly Provider[] | undefined) {
  const [flow, setFlow] = useState<LoginFlow>();
  // 还没结束的那次接入的 loginId。组件卸载时没有机会读到最新的 state，所以另外记一份，用来发取消。
  const unfinished = useRef<string>(undefined);

  useEffect(() => {
    const unsubscribe = subscribeLive({
      onEvent: (event) => {
        if (event.type !== "login") return;
        if (event.loginId === unfinished.current && isFinished(event.step))
          unfinished.current = undefined;
        setFlow((current) => loginEvent(current, event));
      },
      onDown: () => {
        const loginId = unfinished.current;
        if (!loginId) return;
        unfinished.current = undefined;
        setFlow((current) => loginFailed(current, loginId, DISCONNECTED));
      },
    });
    return () => {
      unsubscribe();
      if (unfinished.current) sendToServer({ type: "login.cancel", loginId: unfinished.current });
    };
  }, []);

  const fail = (loginId: string, message: string) => {
    if (unfinished.current === loginId) unfinished.current = undefined;
    setFlow((current) => loginFailed(current, loginId, message));
  };

  const start = (providerId: string, method?: AuthMethod) => {
    const loginId = randomId();
    unfinished.current = loginId;
    setFlow(beginLogin(loginId, providerId, method));
    api("POST /api/providers/:id/login", {
      params: { id: providerId },
      body: method ? { loginId, method } : { loginId },
    }).catch((error: unknown) => fail(loginId, errorText(error)));
  };

  return {
    provider: providers?.find((p) => p.id === flow?.providerId),
    step: flow?.step,
    start,
    answer(value: string) {
      if (!flow || isFinished(flow.step)) return;
      if (sendToServer({ type: "login.answer", loginId: flow.loginId, value }))
        setFlow(loginAnswered(flow, value));
      else fail(flow.loginId, DISCONNECTED);
    },
    retry() {
      if (flow) start(flow.providerId, flow.method);
    },
    close() {
      if (flow && !isFinished(flow.step))
        sendToServer({ type: "login.cancel", loginId: flow.loginId });
      unfinished.current = undefined;
      setFlow(undefined);
    },
  };
}
