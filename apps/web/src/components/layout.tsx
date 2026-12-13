/**
 * 页面的外框：左侧栏加主区域（窄屏时侧栏收进抽屉），普通页面的标题区，以及空状态。
 * 对话类页面（Bot 页、群聊）自己管理滚动，因为输入框要固定在底部；其余页面用 `Page`，整页滚动。
 */
import { type ReactNode, useState } from "react";
import { useLocation } from "react-router";
import { BotAvatar, type BotMood } from "@/components/bot-avatar.tsx";
import { Icon } from "@/components/icon.tsx";
import { Logo } from "@/components/logo.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Sheet, SheetContent } from "@/components/ui/sheet.tsx";
import { cn } from "@/lib/utils.ts";

/**
 * 侧栏加主区域。宽屏时侧栏固定在左边；窄于 768px 时收起，顶部出现菜单按钮，点了从左边滑出。
 * 跳到别的页面后抽屉自动收起。
 */
export function Shell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  const { pathname } = useLocation();
  // 记下打开抽屉时的地址：地址一变就算关上，不需要另外监听跳转。
  const [openAt, setOpenAt] = useState<string>();
  return (
    <div className="flex h-dvh bg-background">
      <aside className="hidden w-sidebar shrink-0 border-r md:flex">{sidebar}</aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-2 md:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="打开侧栏"
            onClick={() => setOpenAt(pathname)}
          >
            <Icon name="menu" />
          </Button>
          <Logo className="size-7" />
          <span className="text-title font-semibold">minibot</span>
        </div>
        <main className="min-h-0 flex-1">{children}</main>
      </div>
      <Sheet
        open={openAt === pathname}
        onOpenChange={(open) => setOpenAt(open ? pathname : undefined)}
      >
        <SheetContent title="侧栏">{sidebar}</SheetContent>
      </Sheet>
    </div>
  );
}

/** 普通页面（机器、团队记忆、设置）：居中、最宽 1120px，上面是标题和右侧的操作，整页滚动。 */
export function Page({
  title,
  description,
  actions,
  narrow = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** 只有一列表单的页面用窄一点的宽度（860px）。 */
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div
        className={cn(
          "mx-auto flex flex-col gap-6 px-4 py-8 md:px-6",
          narrow ? "max-w-content" : "max-w-page",
        )}
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-headline-lg">{title}</h1>
            {description && <p className="text-body-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex gap-2">{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  );
}

/** 空状态：一个大一点的 Bot 头像、一句话说这里会有什么，以及怎么让它有。 */
export function EmptyState({
  botId,
  mood = "idle",
  title,
  children,
}: {
  botId: string;
  mood?: BotMood;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <BotAvatar id={botId} size={72} mood={mood} />
      <p className="text-title">{title}</p>
      {children && <div className="max-w-sm text-body-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
