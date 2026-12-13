import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { connectSocket, retryDelay, type SocketStatus } from "./socket.ts";

/** 假的 WebSocket：记下建过的每一条连接，由测试决定它什么时候连上、断开、收到消息。 */
class FakeSocket extends EventTarget {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  url: string;
  readyState = 0;
  sent: string[] = [];
  constructor(url: string) {
    super();
    this.url = url;
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  accept() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  drop() {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }
  receive(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

function setup(t: TestContext) {
  FakeSocket.all = [];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const log: string[] = [];
  const statuses: SocketStatus[] = [];
  const socket = connectSocket({
    url: "ws://test/ws",
    onOpen: () => log.push("open"),
    onDown: () => log.push("down"),
    onMessage: (data) => log.push(`message:${String(data)}`),
    onStatus: (status) => statuses.push(status),
    WebSocket: FakeSocket as unknown as typeof WebSocket,
  });
  return { socket, log, statuses };
}

test("retryDelay：1 秒起每次翻倍，最多 30 秒", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 50].map(retryDelay),
    [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000],
  );
});

test("连上后收消息、发消息；没连上时 send 返回 false", (t) => {
  const { socket, log } = setup(t);
  assert.equal(socket.send("早了"), false);
  const first = FakeSocket.all[0]!;
  assert.equal(first.url, "ws://test/ws");
  first.accept();
  first.receive("你好");
  assert.equal(socket.send("回答"), true);
  assert.deepEqual(first.sent, ["回答"]);
  assert.deepEqual(log, ["open", "message:你好"]);
});

test("断开后按退避重连，重新连上后间隔从头算", (t) => {
  const { log, statuses } = setup(t);
  FakeSocket.all[0]!.accept();
  FakeSocket.all[0]!.drop();
  assert.equal(FakeSocket.all.length, 1);
  t.mock.timers.tick(999);
  assert.equal(FakeSocket.all.length, 1);
  t.mock.timers.tick(1);
  assert.equal(FakeSocket.all.length, 2);

  // 第二次没连上：再等 2 秒。
  FakeSocket.all[1]!.drop();
  t.mock.timers.tick(1999);
  assert.equal(FakeSocket.all.length, 2);
  t.mock.timers.tick(1);
  assert.equal(FakeSocket.all.length, 3);

  FakeSocket.all[2]!.accept();
  FakeSocket.all[2]!.drop();
  t.mock.timers.tick(1000);
  assert.equal(FakeSocket.all.length, 4);

  assert.deepEqual(log, ["open", "down", "down", "open", "down"]);
  assert.deepEqual(statuses, ["open", "reconnecting", "reconnecting", "open", "reconnecting"]);
});

test("close 之后不再重连，也不再调用回调", (t) => {
  const { socket, log } = setup(t);
  const first = FakeSocket.all[0]!;
  first.accept();
  socket.close();
  first.receive("晚了");
  first.drop();
  t.mock.timers.tick(60_000);
  assert.equal(FakeSocket.all.length, 1);
  assert.deepEqual(log, ["open"]);
  assert.equal(socket.send("x"), false);
});

test("等重连的时候 close，定时器被取消", (t) => {
  const { socket } = setup(t);
  FakeSocket.all[0]!.drop();
  socket.close();
  t.mock.timers.tick(60_000);
  assert.equal(FakeSocket.all.length, 1);
});
