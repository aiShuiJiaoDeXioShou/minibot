/**
 * 新建 Bot 时选头像（DESIGN.md「新建 Bot 的弹窗」）：头像预览的左下角有一个「编辑头像」的小按钮，
 * 点了弹出浮层，六种形状乘六种颜色排成一格一个，点一格就选中并关上浮层。
 * 只管显示和选择，选中的值由外层保存。
 */
import type { BotAvatarLook } from "@minibot/protocol/api";
import { useState } from "react";
import { BOT_COLORS, BOT_SHAPES, BotAvatar } from "#components/graphics/bot-avatar.tsx";
import { Icon } from "#components/graphics/icon.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "#components/ui/popover.tsx";

/**
 * 头像预览加「编辑头像」按钮。
 * @param props.id 预览用的 id，只影响眨眼的节奏
 * @param props.value 现在显示的头像
 * @param props.onChange 选了一个头像
 */
export function AvatarPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: BotAvatarLook;
  onChange: (avatar: BotAvatarLook) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex shrink-0">
      <BotAvatar id={id} avatar={value} size={56} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="编辑头像"
            title="编辑头像"
            className="absolute -bottom-1 -left-1 inline-flex size-6 cursor-pointer items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:text-foreground"
          >
            <Icon name="edit" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-3">
          <p className="pb-2 text-label-md text-muted-foreground">选一个头像</p>
          <div role="radiogroup" aria-label="头像" className="grid grid-cols-6 gap-1">
            {BOT_COLORS.map((color) =>
              BOT_SHAPES.map((shape) => {
                const selected = value.shape === shape && value.color === color;
                return (
                  <button
                    key={`${shape}-${color}`}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`形状 ${BOT_SHAPES.indexOf(shape) + 1}，颜色 ${color}`}
                    onClick={() => {
                      onChange({ shape, color });
                      setOpen(false);
                    }}
                    className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg border border-transparent hover:bg-accent aria-checked:border-border aria-checked:bg-accent"
                  >
                    <BotAvatar id={`${id}-${shape}-${color}`} avatar={{ shape, color }} size={28} />
                  </button>
                );
              }),
            )}
          </div>
        </PopoverContent>
      </Popover>
    </span>
  );
}
