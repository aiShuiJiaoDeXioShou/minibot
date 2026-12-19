/**
 * 在网页里接入一个模型 provider 的过程（PRD M-5、M-6），写成不依赖 React 的状态和几个转换函数。
 * 网页发起一次接入（`POST /api/providers/:id/login`，`loginId` 由网页生成），之后 server 经 `/ws` 一步步发来
 * `LoginStep`，用户的回答再经 `/ws` 发回去。把它接到界面和连接上的是 `use-model-login.ts`。
 */
import type { AuthMethod, LoginStep, ServerEvent } from "@minibot/protocol/api";

/** 一次正在进行（或刚结束）的接入。`method` 是这次用的接入方式，重试时沿用；还不知道时没有。 */
export type LoginFlow = {
  loginId: string;
  providerId: string;
  method?: AuthMethod | undefined;
  step: LoginStep;
};

/** 这一步是不是最后一步：`done` 和 `error` 之后这次接入不再有事件。 */
export function isFinished(step: LoginStep): boolean {
  return step.kind === "done" || step.kind === "error";
}

/** 发起一次接入时的状态：server 的第一步还没到，先显示等待。 */
export function beginLogin(loginId: string, providerId: string, method?: AuthMethod): LoginFlow {
  return { loginId, providerId, method, step: { kind: "waiting", message: "正在开始…" } };
}

/**
 * 收到一条 `login` 事件后的状态。不是这次接入的（别的 `loginId`，例如同一个账号在另一个标签页发起的）、
 * 或者这次接入已经结束之后才到的，都忽略。
 */
export function loginEvent(
  flow: LoginFlow | undefined,
  event: Extract<ServerEvent, { type: "login" }>,
): LoginFlow | undefined {
  if (!flow || event.loginId !== flow.loginId || isFinished(flow.step)) return flow;
  return { ...flow, step: event.step };
}

/**
 * 用户回答了当前这一步之后的状态：在 server 的下一步到来之前显示等待，免得同一个回答被提交两次。
 * 回答的是「选接入方式」时记下选了哪种。
 */
export function loginAnswered(flow: LoginFlow, value: string): LoginFlow {
  const method =
    flow.step.kind === "choose" ? flow.step.options.find((o) => o.id === value)?.id : flow.method;
  return { ...flow, method, step: { kind: "waiting", message: "正在继续…" } };
}

/**
 * 这次接入在网页这边失败了（发起的请求出错、回答没发出去、连接断了）：变成出错的最后一步。
 * 已经结束的、或者已经换成另一次接入的，不变。
 */
export function loginFailed(
  flow: LoginFlow | undefined,
  loginId: string,
  message: string,
): LoginFlow | undefined {
  if (!flow || flow.loginId !== loginId || isFinished(flow.step)) return flow;
  return { ...flow, step: { kind: "error", message } };
}
