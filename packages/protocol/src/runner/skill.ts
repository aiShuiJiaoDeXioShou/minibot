/**
 * `skill` 工具里由 server 执行的动作（D4）的参数，和技能、连接共用的归属参数 `OwnerArg`。
 * 上传和取用技能文件的 HTTP 接口在 `http.ts`。
 *
 * 参数里没列出的字段原样留在解析结果里（`looseObject`）。
 */
import { z } from "zod";
import { filled, looseObject } from "#common/fields.ts";

/** 技能和连接的归属，从 Bot 的角度说：`team` 是团队共享的，`bot` 是发起调用的这个 Bot 自己的。 */
export const ownerArgSchema = z.enum(["team", "bot"]);

/** 技能和连接的归属，见 `ownerArgSchema`。 */
export type OwnerArg = z.infer<typeof ownerArgSchema>;

/**
 * `skill` 工具里由 server 执行的动作（D4）。取用（`use`）不走 `call`：runner 直接经 HTTP 取这条技能的全部文件（`SKILL_PATH`）。
 * - `install`：把先上传好的技能文件夹（`SKILL_UPLOAD_PATH` 返回的 `uploadId`）装成技能。server 按 Agent Skills 的规则校验，
 *   不合规时失败并写明违反了哪条；同名同归属的已经存在时覆盖。`owner` 不写是 `bot`。
 * - `list`：它能用的全部技能（团队共享的加它自己的），带归属。
 * - `remove`、`move`：`owner` 是要操作的那一条的归属，不写时按同名时的优先级（先找它自己的，再找团队的）；`move` 的 `to` 是新的归属，
 *   新归属下已经有同名的时失败。
 */
export const skillArgsSchema = z.discriminatedUnion("action", [
  looseObject({
    action: z.literal("install"),
    uploadId: filled,
    owner: ownerArgSchema.optional(),
  }),
  looseObject({ action: z.literal("list") }),
  looseObject({ action: z.literal("remove"), name: filled, owner: ownerArgSchema.optional() }),
  looseObject({
    action: z.literal("move"),
    name: filled,
    owner: ownerArgSchema.optional(),
    to: ownerArgSchema,
  }),
]);

/** `skill` 工具的参数，各个动作见 `skillArgsSchema`。 */
export type SkillArgs = z.infer<typeof skillArgsSchema>;
