/**
 * `read` 工具：读取文本文件，大文件可以按行号分段读。读到的内容过长时只保留开头和结尾（`shared.ts` 的 `truncate`）。
 */
import { readFile } from "node:fs/promises";
import { resolvePath, type ToolDef, truncate } from "./shared.ts";

/** `read` 工具。没有读全文件时，结果末尾写明共几行、读的是哪几行。 */
export const readTool: ToolDef = {
  name: "read",
  description: "读取文本文件。可以用 offset（从 1 开始的行号）和 limit 分段读大文件。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径，相对路径相对于用户主目录" },
      offset: { type: "number", description: "从第几行开始，默认 1" },
      limit: { type: "number", description: "最多读多少行，默认 2000" },
    },
    required: ["path"],
  },
  async execute(params) {
    const lines = (await readFile(resolvePath(String(params.path)), "utf8")).split("\n");
    const start = Math.max(1, Number(params.offset ?? 1));
    const end = Math.min(lines.length, start - 1 + Number(params.limit ?? 2000));
    const body = truncate(lines.slice(start - 1, end).join("\n"));
    if (start === 1 && end === lines.length) return body;
    return `${body}\n\n（共 ${lines.length} 行，以上是第 ${start}–${end} 行）`;
  },
};
