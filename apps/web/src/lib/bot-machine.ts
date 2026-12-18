/**
 * Bot 和它所在的机器在界面上怎么显示（D1）：选机器的选项怎么排、头像的神态和在线圆点。
 * 没有机器不是离线：头像是空闲的神态，不画在线圆点（DESIGN.md「侧栏的行」）。
 */
import type { Machine } from "@minibot/protocol/api";

/** 选择框里「先不安排」那一项的值。机器 id 是 runner 生成的 UUID，不会和它相同。 */
export const NO_MACHINE = "none";

/** 选机器的选项：主机在最前面，其余按名称排。 */
export function machineChoices(machines: readonly Machine[]): Machine[] {
  return machines.toSorted(
    (a, b) => Number(b.isHost) - Number(a.isHost) || a.name.localeCompare(b.name, "zh-CN"),
  );
}

/**
 * 新建 Bot 时默认选哪台：指定了就用它，否则是主机；都没有时是「先不安排」。
 * @param preset 从机器页某台机器点进来时的那台
 */
export function initialMachine(machines: readonly Machine[], preset?: string): string {
  if (preset && machines.some((m) => m.id === preset)) return preset;
  return machines.find((m) => m.isHost)?.id ?? NO_MACHINE;
}

/**
 * Bot 头像的神态和右下角的在线圆点。
 * @param machine 它所在的机器；没有机器时不传
 * @param running 它有没有正在执行的任务
 * @returns `presence` 没有时不画圆点
 */
export function botLook(
  machine: Machine | undefined,
  running: boolean,
): { mood: "idle" | "working" | "offline"; presence?: "online" | "offline" } {
  if (!machine) return { mood: "idle" };
  if (!machine.online) return { mood: "offline", presence: "offline" };
  return { mood: running ? "working" : "idle", presence: "online" };
}
