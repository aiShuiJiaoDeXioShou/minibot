/**
 * Bot 的四个基本工具的登记处：`bash`、`read`、`write`、`edit`，以 runner 的系统用户身份直接操作本机。
 * 一个工具一个文件，共用的零件（`ToolDef`、截断、路径、写文件排队）在 `shared.ts`。
 * 每个任务都有这四个工具，排在各功能的工具前面（`features/features.ts` 的 `jobTools`）。
 */
import { bashTool } from "./bash.ts";
import { editTool } from "./edit.ts";
import { readTool } from "./read.ts";
import type { ToolDef } from "./shared.ts";
import { writeTool } from "./write.ts";

/** 每个任务都用这四个工具，按这个顺序。工具本身没有状态，多个任务共用同一组定义。 */
export const tools: ToolDef[] = [bashTool, readTool, writeTool, editTool];
