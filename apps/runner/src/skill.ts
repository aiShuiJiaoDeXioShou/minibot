/**
 * D4 技能：`skill` 工具。`install`、`list`、`remove`、`move` 经 `call` 请 server 执行（`install` 先把文件夹经 `SKILL_UPLOAD_PATH` 上传）；
 * `use` 经 `SKILL_PATH` 取回这条技能的全部文件，写到机器上 `bots/<botId>/skills/<name>/`（`home.ts` 的 `skillDir`），
 * 把 `SKILL.md` 的正文和这个目录的路径交给模型。系统提示词里列出 `job.skills` 的名称和说明（不带正文）。
 */
import type { Feature } from "./features.ts";

/** 技能这条功能。 */
export const skillFeature: Feature = {
  // shortcut: D4 在这里加上 `skill` 工具和系统提示词里的技能清单；物化技能（取回文件写进 `skillDir`）也写在这个文件里。
};
