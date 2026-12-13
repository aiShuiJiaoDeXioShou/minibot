/**
 * 小标签，拷自 shadcn/ui（new-york-v4），按 DESIGN.md 改成两种：状态标签（胶囊、带浅色底）和
 * `outline` 小标签（例行任务的触发方式）。状态用哪种颜色由 `components/status.tsx` 决定，别处不直接挑颜色。
 */
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1.5 text-label-sm whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "h-5.5 rounded-full bg-muted px-2.5 font-medium text-muted-foreground",
        success: "h-5.5 rounded-full bg-success-container px-2.5 font-medium text-success",
        brand: "h-5.5 rounded-full bg-brand-container px-2.5 font-medium text-brand",
        attention: "h-5.5 rounded-full bg-attention-container px-2.5 font-medium text-attention",
        destructive:
          "h-5.5 rounded-full bg-destructive-container px-2.5 font-medium text-destructive",
        outline: "h-5 rounded-sm border px-1.5 text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

/** 小标签。 */
function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge };
