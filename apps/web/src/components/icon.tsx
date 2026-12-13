/** 图标组件。全站只有这里写 `<svg>`，别处一律用 `<Icon name="…" />`（lint 规则 minibot/no-raw-svg）。 */
import { createElement } from "react";
import { GLYPHS, ICON_ATTRS, type Shape } from "./icon-glyphs.ts";

/** 可用的图标名。 */
export type IconName = keyof typeof GLYPHS;

/**
 * 一个 16px 的线性图标，颜色跟随所在位置的文字颜色。
 * 图标本身对读屏软件隐藏：只有图标的按钮要在按钮上写 `aria-label`。
 * @param props.className 只用来调位置（如 `shrink-0`），不用来改大小和线宽
 */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const shapes: Shape[] = GLYPHS[name];
  return (
    <svg {...ICON_ATTRS} width={16} height={16} aria-hidden="true" className={className}>
      {/* 一个图标里的元素顺序固定不变，可以用下标当 key。 */}
      {shapes.map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
    </svg>
  );
}
