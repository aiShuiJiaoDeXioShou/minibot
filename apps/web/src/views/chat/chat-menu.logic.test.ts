import assert from "node:assert/strict";
import { test } from "node:test";
import { chatDeletionText } from "./chat-menu.logic.ts";

const names = new Map([["b1", "主机"]]);
const name = (id: string) => names.get(id);

test("删除群聊的说明：消息条数，有例行任务时列出来，找不到的 Bot 写成已删除", () => {
  assert.equal(chatDeletionText({ messages: 0, routines: [] }, name), "这个群聊里还没有消息。");
  assert.equal(
    chatDeletionText({ messages: 12, routines: [] }, name),
    "里面的 12 条消息会全部删除，不能恢复。",
  );
  assert.equal(
    chatDeletionText(
      {
        messages: 3,
        routines: [
          { id: "r1", name: "每分钟巡检", botId: "b1" },
          { id: "r2", name: "告警", botId: "gone" },
        ],
      },
      name,
    ),
    "里面的 3 条消息会全部删除，不能恢复。把结果发到这里的 2 条例行任务也会一起删除：主机的「每分钟巡检」、已删除的 Bot 的「告警」。",
  );
});
