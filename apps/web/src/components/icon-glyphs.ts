/**
 * 全站的图标图形，只在这一个文件里定义。画新图标、改图标之前先读 .agents/skills/minibot-icons/SKILL.md。
 * 图形是普通数据而不是 JSX，这样预览脚本（icon-preview.ts）不经过构建就能读到。
 */

/** 每个图标的 `<svg>` 上都带的属性：16×16 的画布、跟随文字颜色的 1.75 线条、圆头圆角（DESIGN.md 的 Shapes 一节）。 */
export const ICON_ATTRS = {
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** 图形里的一个元素。只有这三种、只有这些属性：颜色、线宽、填充和变换都不能单独指定。 */
export type Shape =
  | ["path", { d: string }]
  | ["rect", { x: number; y: number; width: number; height: number; rx: number }]
  | ["circle", { cx: number; cy: number; r: number }];

/** 图标名到图形的对照表。 */
export const GLYPHS = {
  terminal: [
    ["rect", { x: 1.5, y: 2.5, width: 13, height: 11, rx: 2.5 }],
    ["path", { d: "M4.75 6 6.75 8l-2 2M8.75 10h2.5" }],
  ],
  file: [
    [
      "path",
      {
        d: "M9.25 1.5H4.75A1.75 1.75 0 0 0 3 3.25v9.5c0 .97.78 1.75 1.75 1.75h6.5c.97 0 1.75-.78 1.75-1.75v-7.5L9.25 1.5ZM6 8.5h4M6 11.25h2.5",
      },
    ],
  ],
  clock: [
    ["circle", { cx: 8, cy: 8, r: 6.25 }],
    ["path", { d: "M8 4.5V8l2.25 1.5" }],
  ],
  machine: [
    ["rect", { x: 1.75, y: 2, width: 12.5, height: 12, rx: 2.25 }],
    ["path", { d: "M1.75 8h12.5M4.75 5h.01M4.75 11h.01" }],
  ],
  memory: [
    ["path", { d: "M3 12.75v-9.5c0-.97.78-1.75 1.75-1.75H13v13H4.75a1.75 1.75 0 0 1 0-3.5H13" }],
  ],
  settings: [
    ["path", { d: "M2 4.75h7M7 11.25h7" }],
    ["circle", { cx: 11.25, cy: 4.75, r: 2.25 }],
    ["circle", { cx: 4.75, cy: 11.25, r: 2.25 }],
  ],
  send: [["path", { d: "M8 13.25V3M3.75 7 8 2.75 12.25 7" }]],
  "chevron-right": [["path", { d: "M6 3.5 10.5 8 6 12.5" }]],
  "chevron-down": [["path", { d: "M3.5 6 8 10.5 12.5 6" }]],
  plus: [["path", { d: "M8 2.75v10.5M2.75 8h10.5" }]],
  close: [["path", { d: "m3.5 3.5 9 9M12.5 3.5l-9 9" }]],
  check: [["path", { d: "M2.75 8.5 6.25 12l7-7.5" }]],
  copy: [
    ["rect", { x: 6, y: 6, width: 8.5, height: 8.5, rx: 2 }],
    [
      "path",
      {
        d: "M3.25 10.5c-.97 0-1.75-.78-1.75-1.75v-5.5c0-.97.78-1.75 1.75-1.75h5.5c.97 0 1.75.78 1.75 1.75",
      },
    ],
  ],
  trash: [
    [
      "path",
      {
        d: "M2.5 4.75h11M6.5 1.75h3M3.75 4.75v7.75c0 .97.78 1.75 1.75 1.75h5c.97 0 1.75-.78 1.75-1.75V4.75",
      },
    ],
  ],
  menu: [["path", { d: "M2.5 4h11M2.5 8h11M2.5 12h11" }]],
} satisfies Record<string, Shape[]>;
