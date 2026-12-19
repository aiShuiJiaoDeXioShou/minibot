/**
 * 团队记忆（PRD K-1、K-2，D6）：Bot 的 `team_memory` 工具在 server 这边的处理函数。全文存在 `settings` 那一行的 `team_memory` 列，
 * 每次改动记下是哪个 Bot、什么时候，并发 `changed: memory`。网页的只读接口在 `api/memory.ts`。
 *
 * 几个不明显的选择：
 * - 改动在一个事务里先 `select … for update` 锁住那一行再写，两个 Bot 同时改时后一个等前一个提交后读到新的全文，不会互相盖掉。
 * - 不限制大小（K-1）。
 * - `append`、`replace` 成功后把改完的全文交给模型：这次任务的系统提示词里那份是任务开始时的，改过之后就旧了，
 *   模型看着旧的那份可能再追加一遍同样的内容。
 * - `replace` 的规则和 runner 的 `edit` 工具一样：原文按字面匹配，必须恰好出现一次；没找到和出现多次分别报错，都不改。
 */
import type { TeamMemoryArgs } from "@minibot/protocol";
import { eq } from "drizzle-orm";
import type { Db } from "#core/db/client.ts";
import type { Events } from "#core/ws/events.ts";
import type { CallSource } from "#core/hub/hub.ts";
import { settings } from "#core/db/schema/index.ts";
import { loadSettings } from "./settings.ts";

/**
 * 在全文末尾另起一段追加：和原文之间空一行，原文结尾多余的空行去掉。原文是空的（或只有空白）时就是这一段。
 * @returns 追加之后的全文
 */
export function appendParagraph(text: string, paragraph: string): string {
  const head = text.replace(/\s+$/, "");
  const tail = paragraph.trim();
  return head ? `${head}\n\n${tail}` : tail;
}

/**
 * 把 `text` 里恰好出现一次的 `old` 换成 `replacement`。`replacement` 为空时是删掉那一段：两侧剩下的部分之间只留一个空行。
 * @returns 替换之后的全文
 * @throws `old` 没出现或出现不止一次时抛错，信息是给模型看的
 */
export function replaceOnce(text: string, old: string, replacement: string): string {
  const at = text.indexOf(old);
  if (at < 0)
    throw new Error(
      "团队记忆里没有找到要替换的原文，没有改动。先用 read 看现在的全文，原文要逐字一致",
    );
  const count = text.split(old).length - 1;
  if (count > 1)
    throw new Error(
      `要替换的原文在团队记忆里出现了 ${count} 次，没有改动。多带一些上下文，让它只出现一次`,
    );
  const before = text.slice(0, at);
  const after = text.slice(at + old.length);
  if (replacement !== "") return before + replacement + after;
  const left = before.replace(/\s+$/, "");
  const right = after.replace(/^\s+/, "");
  return left && right ? `${left}\n\n${right}` : left || right;
}

// 改完之后交给模型的内容：说明以这份为准，后面是全文。
function changedReply(text: string): string {
  const size = Buffer.byteLength(text);
  if (!text.trim())
    return "已更新团队记忆，现在是空的。系统提示词里的那份是这次任务开始时的，以这里为准。";
  return `已更新团队记忆（${size} 字节）。系统提示词里的那份是这次任务开始时的，已经旧了；改动之后的全文如下，以它为准：\n\n${text}`;
}

/** 团队记忆的处理函数，`createTeamMemory` 建。 */
export type TeamMemory = ReturnType<typeof createTeamMemory>;

/** 建团队记忆的处理函数。 */
export function createTeamMemory(deps: { db: Db; events: Events }) {
  const { db, events } = deps;

  return {
    /**
     * 处理一次 `team_memory` 调用（hub 按 `tools.ts` 的表交过来）。`read` 返回全文；`append`、`replace` 在事务里锁住那一行改，
     * 记下改动的 Bot（`source.botId`）和时间，提交后发 `changed: memory`，返回改完的全文。
     * @throws `replace` 的原文没找到或出现多次时抛错，不改
     */
    async handle(source: CallSource, args: TeamMemoryArgs): Promise<string> {
      if (args.action === "read") {
        const { teamMemory } = await loadSettings(db);
        return teamMemory.trim() ? teamMemory : "团队记忆是空的。";
      }
      // 那一行可能还没有（只在测试里会这样），先插入，`for update` 才锁得住。
      await loadSettings(db);
      const text = await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ teamMemory: settings.teamMemory })
          .from(settings)
          .for("update");
        const current = row?.teamMemory ?? "";
        const next =
          args.action === "append"
            ? appendParagraph(current, args.text)
            : replaceOnce(current, args.old, args.new);
        await tx
          .update(settings)
          .set({
            teamMemory: next,
            teamMemoryUpdatedAt: new Date(),
            teamMemoryUpdatedBy: source.botId,
          })
          .where(eq(settings.id, 1));
        return next;
      });
      events.publish({ type: "changed", resource: "memory" });
      return changedReply(text);
    },
  };
}
