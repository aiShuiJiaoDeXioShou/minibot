/**
 * 把账号的几种行转成接口里的类型：成员、新生成的邀请和重置链接、邀请和重置链接还能不能用。`Date` 在这里转成毫秒。
 * 链接不能用时的原因是给人看的中文原文，网页直接显示；用链接注册或重置失败时（410）报的也是这些原文。
 */
import type {
  Invite,
  InviteStatus,
  Member,
  PasswordReset,
  ResetStatus,
} from "@minibot/protocol/api";
import type { InviteRow, MemberRow, ResetRow } from "./account.repository.ts";

/** 把一行成员转成接口里的 `Member`。 */
export function presentMember(row: MemberRow): Member {
  return { id: row.id, name: row.name, email: row.email };
}

/**
 * 新生成的邀请或重置链接：随机串原文和失效时间。两者在接口里的样子相同。
 * @param token 随机串原文，只在这一次返回
 */
export function presentLink(token: string, expiresAt: Date): Invite & PasswordReset {
  return { token, expiresAt: expiresAt.getTime() };
}

/**
 * 一条邀请现在能不能用：没有这一行（链接不对）、用过了、过期了都不能用，各有一句原因。
 * @param row 按链接里的随机串查到的那一行，没查到时是 `undefined`
 * @param now 现在的时间，毫秒
 */
export function presentInviteStatus(row: InviteRow | undefined, now: number): InviteStatus {
  if (!row) return { valid: false, reason: "邀请链接不对，请向发给你的人确认" };
  if (row.usedAt) return { valid: false, reason: "这条邀请已经用过了，请让团队里的人重新生成一条" };
  if (row.expiresAt.getTime() <= now)
    return { valid: false, reason: "这条邀请已经过期，请让团队里的人重新生成一条" };
  return { valid: true, expiresAt: row.expiresAt.getTime() };
}

/**
 * 一条重置链接现在能不能用：没有这一行、用过了、作废了、过期了都不能用，各有一句原因；能用时带上是给哪个成员的。
 * @param row 按链接里的随机串查到的那一行，没查到时是 `undefined`
 * @param now 现在的时间，毫秒
 */
export function presentResetStatus(row: ResetRow | undefined, now: number): ResetStatus {
  if (!row) return { valid: false, reason: "重置链接不对，请向发给你的人确认" };
  if (row.usedAt)
    return { valid: false, reason: "这条重置链接已经用过了。忘了新密码的话，请让同事重新生成一条" };
  if (row.revokedAt)
    return {
      valid: false,
      reason:
        "这条重置链接已经作废：之后又生成过新的，或者密码已经改过了。还需要的话，请用最新的那一条或让同事重新生成",
    };
  if (row.expiresAt.getTime() <= now)
    return { valid: false, reason: "这条重置链接已经过期，请让同事重新生成一条" };
  return { valid: true, expiresAt: row.expiresAt.getTime(), member: presentMember(row.member) };
}
