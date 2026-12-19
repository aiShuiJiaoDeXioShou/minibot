/** minibot 的 logo：小写 m 加一个圆点。图形与 apps/web/public/logo.svg 一致，用法见 DESIGN.md 的 Logo 一节。 */

/**
 * logo 图形。m 跟随所在位置的文字颜色，圆点用品牌蓝，所以会跟着页面的深浅色切换。
 * 图形本身对读屏软件隐藏：旁边要写出产品名，或者在容器上写 `aria-label`。
 * @param props.className 控制大小和位置，如 `size-8`
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <path
        d="M4.7 23.4V13.4a4 4 0 0 1 8 0v10M12.7 13.4a4 4 0 0 1 8 0v10"
        stroke="currentColor"
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={26.7} cy={9.15} r={3.1} className="fill-brand" />
    </svg>
  );
}
