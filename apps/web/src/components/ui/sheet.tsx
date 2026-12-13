/**
 * 从左边滑出的抽屉，拷自 shadcn/ui（new-york-v4）的 sheet，基于 Radix Dialog。只用来在窄屏上放侧栏，
 * 所以只留了左侧这一种；关闭按钮由放进去的内容自己决定。
 */
import { Dialog as SheetPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** 抽屉的根，`open` 和 `onOpenChange` 控制开关。 */
function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

/** 抽屉本体。`title` 只给读屏软件用，不显示。 */
function SheetContent({
  className,
  children,
  title,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { title: string }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className="fixed inset-0 z-50 bg-black/40"
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        aria-describedby={undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-sidebar max-w-[85vw] flex-col shadow-popover",
          className,
        )}
        {...props}
      >
        <SheetPrimitive.Title className="sr-only">{title}</SheetPrimitive.Title>
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

export { Sheet, SheetContent };
