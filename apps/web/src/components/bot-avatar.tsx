/**
 * 头像。Bot 是一个彩色的小身体加两只白眼睛，眼睛和身体的动作表示它此刻在做什么（DESIGN.md「头像」一条）；
 * 成员是灰色圆形加名字的第一个字。形状不同，所以不靠颜色也分得出是人还是 Bot。
 *
 * Bot 的形状和颜色由 id 算出来，改名后头像不变。动作的关键帧在 index.css（`.bot-avatar`），这里只设 `data-mood`。
 * 这是插画不是图标，不走 `<Icon>`；.oxlintrc.json 对这个文件关掉了 no-raw-svg。
 */
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils.ts";

/** 全部身体形状，设计稿的组件页用它逐个展示。 */
export const BOT_SHAPES = ["round", "squircle", "pill", "cloud", "gear", "pebble"] as const;
const SHAPES = BOT_SHAPES;

/** 身体的形状。 */
export type BotShape = (typeof SHAPES)[number];

/**
 * 头像的神态：`idle` 偶尔眨眼；`working` 身体上下晃、眼睛左右看；`offline` 闭眼、变灰、冒出 z；
 * `happy` 眯眼跳一下（任务完成）；`sad` 眼角下垂（任务失败）。
 */
export type BotMood = "idle" | "working" | "offline" | "happy" | "sad";

// Tailwind 只生成源码里完整出现过的类名，所以六个颜色要逐个写出来。
const FILLS = ["fill-bot-1", "fill-bot-2", "fill-bot-3", "fill-bot-4", "fill-bot-5", "fill-bot-6"];
const TEXTS = ["text-bot-1", "text-bot-2", "text-bot-3", "text-bot-4", "text-bot-5", "text-bot-6"];

const fnv1a = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

/**
 * 由 Bot 的 id 算出形状和颜色（1 到 6）。同一个 id 永远得到同一个结果。
 */
export function botLook(id: string): { shape: BotShape; color: number } {
  const h = fnv1a(id);
  return {
    shape: SHAPES[h % SHAPES.length]!,
    color: (Math.floor(h / SHAPES.length) % FILLS.length) + 1,
  };
}

/** 这个 Bot 的头像色作为文字颜色的类名。只给「执行中」的三个圆点用（DESIGN.md 的 Colors 一节）。 */
export function botTextColor(id: string) {
  return TEXTS[botLook(id).color - 1];
}

// 画布 40×40。每种身体给出眼睛的中心高度：眼睛略低于正中，看起来更像小孩子。
const BODIES: Record<BotShape, { eyeY: number; body: ReactNode }> = {
  round: { eyeY: 21, body: <circle cx={20} cy={20} r={18} /> },
  squircle: { eyeY: 21, body: <rect x={3} y={3} width={34} height={34} rx={12} /> },
  pill: { eyeY: 20, body: <rect x={1.5} y={8} width={37} height={24} rx={12} /> },
  cloud: {
    eyeY: 23,
    body: (
      <>
        <circle cx={12.5} cy={23} r={9} />
        <circle cx={21} cy={15.5} r={10.5} />
        <circle cx={28.5} cy={22.5} r={9.5} />
        <rect x={12.5} y={21} width={16} height={11} />
      </>
    ),
  },
  // 六个又宽又短的齿：齿多、齿细时看起来像病菌而不是齿轮。
  gear: {
    eyeY: 20.5,
    body: (
      <>
        <circle cx={20} cy={20} r={14} />
        {[0, 60, 120, 180, 240, 300].map((angle) => (
          <rect
            key={angle}
            x={15}
            y={1.5}
            width={10}
            height={8}
            rx={2.5}
            transform={`rotate(${angle} 20 20)`}
          />
        ))}
      </>
    ),
  },
  pebble: {
    eyeY: 21,
    body: (
      <path d="M20 3.5c8.8 0 16.5 6.2 16.5 15.8 0 10-7.4 17.2-16.8 17.2C10.4 36.5 3.5 30 3.5 20.6 3.5 10.6 11 3.5 20 3.5Z" />
    ),
  },
};

// 眼睛大一点、间距宽一点才显得可爱；20px 的头像上也要看得出是两只眼睛。
const EYE_XS = [15, 25];

function Eyes({ mood, y }: { mood: BotMood; y: number }) {
  if (mood === "happy")
    return (
      <>
        {EYE_XS.map((x) => (
          <path
            key={x}
            d={`M${x - 2.8} ${y + 1.2} Q${x} ${y - 3.2} ${x + 2.8} ${y + 1.2}`}
            className="fill-none stroke-white"
            strokeWidth={2.3}
            strokeLinecap="round"
          />
        ))}
        {/* 开心时脸红：眼睛外侧下方两团半透明的白。 */}
        {[EYE_XS[0]! - 3.5, EYE_XS[1]! + 3.5].map((x) => (
          <ellipse key={x} cx={x} cy={y + 4.2} rx={2.6} ry={1.5} className="fill-white/35" />
        ))}
      </>
    );
  if (mood === "offline")
    return EYE_XS.map((x) => (
      <rect key={x} x={x - 2.5} y={y + 0.8} width={5} height={2} rx={1} className="fill-white" />
    ));
  if (mood === "sad")
    return EYE_XS.map((x, i) => (
      <rect
        key={x}
        x={x - 2.8}
        y={y}
        width={5.6}
        height={2.6}
        rx={1.3}
        transform={`rotate(${i === 0 ? -24 : 24} ${x} ${y + 1.3})`}
        className="fill-white"
      />
    ));
  return EYE_XS.map((x) => (
    <rect
      key={x}
      x={x - 2.1}
      y={y - 3.8}
      width={4.2}
      height={7.6}
      rx={2.1}
      className="fill-white"
    />
  ));
}

/**
 * Bot 头像。名字总是写在头像旁边，所以头像本身对读屏软件隐藏。
 * @param props.size 边长（px），常用 20、24、28、40、72
 * @param props.presence 给了就在右下角画在线圆点；`ringClassName` 是圆点描边的颜色，要和头像所在的底色相同
 */
export function BotAvatar({
  id,
  size = 40,
  mood = "idle",
  presence,
  ringClassName = "border-sidebar",
  className,
}: {
  id: string;
  size?: number;
  mood?: BotMood;
  presence?: "online" | "offline";
  ringClassName?: string;
  className?: string;
}) {
  const look = botLook(id);
  const { eyeY, body } = BODIES[look.shape];
  // 负的延迟让每个头像从各自的进度开始眨眼，一排头像不会同时眨。
  const style = {
    width: size,
    height: size,
    "--bot-delay": `-${(fnv1a(id) % 50) / 10}s`,
  } as CSSProperties;
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={style}>
      <svg
        viewBox="0 0 40 40"
        width={size}
        height={size}
        className="bot-avatar"
        data-mood={mood}
        aria-hidden="true"
      >
        <g className={cn("bot-body", FILLS[look.color - 1])}>
          {body}
          <g className="bot-look">
            <g className="bot-eyes">
              <Eyes mood={mood} y={eyeY} />
            </g>
          </g>
        </g>
        {mood === "offline" && size >= 28 && (
          <>
            {/* 字号按 viewBox 的单位算，跟着头像缩放，所以写在属性上而不是用字号 token。 */}
            <text x={31} y={10} fontSize={9} className="bot-z fill-muted-foreground font-semibold">
              z
            </text>
            <text x={31} y={10} fontSize={7} className="bot-z fill-muted-foreground font-semibold">
              z
            </text>
          </>
        )}
      </svg>
      {presence && (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 rounded-full border-2",
            size >= 32 ? "size-3.5" : "size-3",
            presence === "online" ? "bg-online" : "bg-faint-foreground",
            ringClassName,
          )}
        />
      )}
    </span>
  );
}

/** 成员头像：灰色圆形加名字的第一个字。 */
export function MemberAvatar({
  name,
  size = 28,
  className,
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-muted font-semibold text-muted-foreground",
        size >= 36 ? "text-body-md" : "text-label-sm",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {[...name][0]}
    </span>
  );
}
