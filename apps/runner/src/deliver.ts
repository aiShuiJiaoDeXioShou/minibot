/**
 * D2 成果：`deliver` 工具，把机器上的一个文件交付给团队。runner 读出文件，经 HTTP 上传给 server（`@minibot/protocol` 的
 * `DELIVER_PATH`，任务令牌鉴权，上限 `FILE_MAX_BYTES`）；server 存下并在回复里加一张成果卡片。系统提示词里说明什么时候用它。
 */
import type { Feature } from "./features.ts";

/** 成果这条功能。 */
export const deliverFeature: Feature = {
  // shortcut: D2 在这里加上 `deliver` 工具（`tools`）和系统提示词里的说明（`prompt`）。
};
