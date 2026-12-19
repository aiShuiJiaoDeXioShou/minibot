/**
 * `edit` 工具：把文件里的一段原文换成新的内容。原文要逐字一致、在文件里只出现一次，找不到或不唯一时失败，
 * 错误信息告诉模型下一步怎么做。同一个文件上的 `write`、`edit` 按调用的顺序排队执行（`shared.ts` 的 `queued`）。
 */
import { readFile, writeFile } from "node:fs/promises";
import { queued, resolvePath, type ToolDef } from "./shared.ts";

/** `edit` 工具。成功时返回改过的绝对路径。 */
export const editTool: ToolDef = {
  name: "edit",
  description:
    "把文件里的一段文字替换成另一段。oldText 必须和文件内容逐字一致，并且在文件里只出现一次；不唯一时多带几行上下文。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径，相对路径相对于用户主目录" },
      oldText: { type: "string", description: "要替换的原文" },
      newText: { type: "string", description: "替换后的内容" },
    },
    required: ["path", "oldText", "newText"],
  },
  execute(params) {
    const path = resolvePath(String(params.path));
    const oldText = String(params.oldText);
    return queued(path, async () => {
      const text = await readFile(path, "utf8");
      const count = oldText ? text.split(oldText).length - 1 : 0;
      if (count === 0) throw new Error(`${path} 里没有找到 oldText，先用 read 看一下当前内容`);
      if (count > 1)
        throw new Error(`oldText 在 ${path} 里出现了 ${count} 次，多带几行上下文让它唯一`);
      // 用函数作替换值，newText 里的 `$&` 之类不会被当成替换模式。
      await writeFile(
        path,
        text.replace(oldText, () => String(params.newText)),
      );
      return `已修改 ${path}`;
    });
  },
};
