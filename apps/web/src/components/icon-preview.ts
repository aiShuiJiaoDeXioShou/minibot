/**
 * 把全部图标渲染成一页 HTML，画完或改完图标后用来检查。不属于网页本身，只由 `pnpm icons` 运行。
 * 每个图标按 16px 的实际大小和旁边的文字放在一起，浅色、深色各一份，另有一份放大的用来看结构。
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GLYPHS, ICON_ATTRS, type Shape } from "./icon-glyphs.ts";

// React 的属性名（strokeWidth）转成 SVG 的（stroke-width）；viewBox 本来就是驼峰写法。
const kebab = (key: string) =>
  key === "viewBox" ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const attrs = (record: Record<string, string | number>) =>
  Object.entries(record)
    .map(([key, value]) => `${kebab(key)}="${value}"`)
    .join(" ");
const svg = (shapes: Shape[], size: number) =>
  `<svg ${attrs(ICON_ATTRS)} width="${size}" height="${size}">${shapes
    .map(([tag, shapeAttrs]) => `<${tag} ${attrs(shapeAttrs)} />`)
    .join("")}</svg>`;

const glyphs: [string, Shape[]][] = Object.entries(GLYPHS);
const panel = (background: string, color: string) =>
  `<div class="panel" style="background:${background};color:${color}">${glyphs
    .map(([name, shapes]) => `<span>${svg(shapes, 16)}${name}</span>`)
    .join("")}</div>`;

const out = join(tmpdir(), "minibot-icons.html");
writeFileSync(
  out,
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>minibot 图标</title><style>
body{margin:16px;font:500 14px/1.4 system-ui}
.panel{display:flex;flex-wrap:wrap;gap:12px 24px;padding:16px;border:1px solid #e3e3e3}
.panel span{display:flex;align-items:center;gap:8px}
.big{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.big svg{background:#f3f3f3}
</style>${panel("#ffffff", "#0d0d0d")}${panel("#212121", "#ffffff")}<div class="big">${glyphs
    .map(([, shapes]) => svg(shapes, 96))
    .join("")}</div></html>`,
);
console.log(out);
