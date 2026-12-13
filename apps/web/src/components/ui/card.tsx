/**
 * 卡片，拷自 shadcn/ui（new-york-v4），按 DESIGN.md「卡片」一条改过：白底、1px 描边、16px 圆角、没有阴影。
 */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

/** 卡片外框，内边距 16px。 */
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** 卡片的第一行：左边标题，右边可以放操作。 */
function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex flex-wrap items-center gap-2", className)}
      {...props}
    />
  );
}

/** 卡片标题。 */
function CardTitle({ className, ...props }: React.ComponentProps<"h3">) {
  return <h3 data-slot="card-title" className={cn("text-title", className)} {...props} />;
}

/** 标题下的说明文字。 */
function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn("text-body-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Card, CardDescription, CardHeader, CardTitle };
