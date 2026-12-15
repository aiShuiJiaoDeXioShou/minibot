/**
 * 下拉菜单，拷自 shadcn/ui（new-york-v4），基于 Radix DropdownMenu：键盘上下选择、Esc 关闭、读屏软件可用。
 * 按 DESIGN.md 改过：浮层的样式和 `select.tsx` 的列表相同（带阴影的 popover），只保留用到的几样：根、触发器、浮层、菜单项。
 * 会删除东西的菜单项写 `variant="destructive"`（error 色的字），点了之后照样要弹窗确认。
 */
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** 下拉菜单的根。 */
function DropdownMenu(props: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  return <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

/** 打开菜单的按钮，一般配 `asChild` 套在一个 `Button` 上。 */
function DropdownMenuTrigger(props: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

/** 弹出的浮层，默认贴在触发器下方、左边对齐。 */
function DropdownMenuContent({
  className,
  sideOffset = 4,
  align = "start",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        align={align}
        className={cn(
          "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-popover",
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

/** 菜单里的一项。`variant="destructive"` 用于删除和移除。 */
function DropdownMenuItem({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  variant?: "default" | "destructive";
}) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(
        "relative flex h-9 cursor-pointer items-center gap-2 rounded-sm px-2.5 text-body-sm outline-none select-none focus:bg-accent data-disabled:pointer-events-none data-disabled:text-faint-foreground",
        variant === "destructive" && "text-destructive",
        className,
      )}
      {...props}
    />
  );
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger };
