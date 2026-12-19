/**
 * `write` 工具：写入文件，整个覆盖，目录不存在时自动创建。同一个文件上的 `write`、`edit` 按调用的顺序排队执行（`shared.ts` 的 `queued`）。
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { queued, resolvePath, type ToolDef } from "./shared.ts";

/** `write` 工具。成功时返回写入的绝对路径。 */
export const writeTool: ToolDef = {
  name: "write",
  description: "写入文件，整个覆盖。目录不存在时自动创建。只改一部分时用 edit。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径，相对路径相对于用户主目录" },
      content: { type: "string", description: "文件的全部内容" },
    },
    required: ["path", "content"],
  },
  async execute(params) {
    const path = resolvePath(String(params.path));
    return queued(path, async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, String(params.content));
      return `已写入 ${path}`;
    });
  },
};
