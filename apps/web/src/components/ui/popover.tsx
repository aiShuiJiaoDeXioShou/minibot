/**
 * 浮层，拷自 shadcn/ui（new-york-v4）的 popover，基于 Radix Popover：点外面或按 Esc 关闭，打开时焦点移进浮层。
 * 按 DESIGN.md 改过：样式和下拉选择的列表相同（带阴影的浮层、12px 圆角），默认和触发器一样宽、左对齐。
 */
import { Popover as PopoverPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** 浮层的根，`open` 和 `onOpenChange` 控制开关。 */
function Popover(props: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

/** 点了打开浮层的元素，通常配 `asChild` 用自己的按钮。 */
function PopoverTrigger(props: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

/** 浮层的内容，紧贴在触发器下方。 */
function PopoverContent({
  className,
  align = "start",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "z-50 w-(--radix-popover-trigger-width) rounded-lg border bg-popover p-1 text-popover-foreground shadow-popover outline-none",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverContent, PopoverTrigger };
