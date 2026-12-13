/**
 * 网页和 server 之间那一条 `/ws` 连接：全站只有一条，登录后由外框（`pages/shell.tsx`）用 `useLiveConnection` 建立，
 * 登出或离开时关掉。首次访问流程接入模型时还没有外框，那一页自己建立。
 * 这里把三样东西接在一起：会自己重连的连接（`socket.ts`）、事件怎么改请求缓存（`events.ts`）、TanStack Query 的缓存。
 *
 * 接上「对话」的任务从这里接：要改缓存的事件在 `events.ts` 的 `applyEvent` 里加；不进缓存、只在某个组件里用的
 * （例如只用于实时显示的 `part.delta`）用 `subscribeLive` 订阅。
 */
import type { ClientMessage, ServerEvent } from "@minibot/protocol/api";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { applyEvent, parseEvent, refreshAfterConnect } from "./events.ts";
import { keys } from "./keys.ts";
import { connectSocket, type SocketStatus } from "./socket.ts";

/** 订阅连接上发生的事。两个回调都在事件已经改完缓存之后调用。 */
export type LiveListener = {
  onEvent?: (event: ServerEvent) => void;
  /** 连接断了或没连上。断线期间的事件收不到了，等着某个事件的组件要自己处理（例如接入模型的弹窗）。 */
  onDown?: () => void;
};

let socket: ReturnType<typeof connectSocket> | undefined;
let status: SocketStatus = "connecting";
const listeners = new Set<LiveListener>();
const statusListeners = new Set<() => void>();

function setStatus(next: SocketStatus) {
  status = next;
  for (const listener of statusListeners) listener();
}

/**
 * 建立 `/ws` 连接并保持到返回的函数被调用。每次连上（含重连）把已有的数据重新取一遍；
 * 每次断开或没连上时重新取登录状态：登录失效时握手会被拒绝，这样能回到登录页，而不是一直重连。
 * @returns 关掉连接的函数
 */
function startLive(client: QueryClient): () => void {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const current = connectSocket({
    url: `${scheme}://${location.host}/ws`,
    onOpen: () => refreshAfterConnect(client),
    onDown: () => {
      void client.invalidateQueries({ queryKey: keys.session });
      for (const listener of listeners) listener.onDown?.();
    },
    onMessage: (data) => {
      const event = parseEvent(data);
      if (!event) return;
      applyEvent(client, event);
      for (const listener of listeners) listener.onEvent?.(event);
    },
    onStatus: setStatus,
  });
  socket = current;
  return () => {
    current.close();
    if (socket === current) socket = undefined;
    setStatus("connecting");
  };
}

/** 这个组件挂着的时候保持 `/ws` 连接。同一时刻只应该有一个组件用它。 */
export function useLiveConnection(): void {
  const client = useQueryClient();
  useEffect(() => startLive(client), [client]);
}

/**
 * 订阅事件和断线。
 * @returns 取消订阅的函数
 */
export function subscribeLive(listener: LiveListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * 经 `/ws` 给 server 发一条消息。
 * @returns 连接没开着时不发送，返回 `false`
 */
export function sendToServer(message: ClientMessage): boolean {
  return socket?.send(JSON.stringify(message)) ?? false;
}

const subscribeStatus = (listener: () => void) => {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
};

/** 连接现在的状态，变化时重新渲染。`reconnecting` 时页面上的数据可能不是最新的。 */
export function useLiveStatus(): SocketStatus {
  return useSyncExternalStore(subscribeStatus, () => status);
}
