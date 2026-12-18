/**
 * 看板（D6）的外框：标题、五个标签（概况 / 记忆 / 技能 / 连接 / 成果）和每个标签顶部同一句话。
 * 五个标签是五个地址，和 Bot 页的标签一样用 NavLink。每个标签的内容在同目录各自的文件里。
 */
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { Page } from "@/components/layout.tsx";
import { type BoardTab, usePaths } from "@/lib/paths.ts";

const TABS: { tab: BoardTab; label: string }[] = [
  { tab: "overview", label: "概况" },
  { tab: "memory", label: "记忆" },
  { tab: "skills", label: "技能" },
  { tab: "connections", label: "连接" },
  { tab: "deliverables", label: "成果" },
];

const tabClass =
  "inline-flex h-7 items-center rounded-full px-3 text-label-md font-medium whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:ring-1 aria-[current=page]:ring-border";

/**
 * 看板的一页：外框加当前标签的内容。
 * @param props.children 当前标签的内容
 */
export function BoardFrame({ children }: { children: ReactNode }) {
  const paths = usePaths();
  return (
    <Page title="看板">
      {/* 标题下面是分段控件，再下面是那一句话（DESIGN.md「看板」）。窄屏下分段控件横向滚动，不换行。 */}
      <div className="-mt-2 flex flex-col gap-3">
        <div className="max-w-full overflow-x-auto">
          <nav aria-label="看板" className="flex w-fit gap-0.5 rounded-full bg-muted p-0.75">
            {TABS.map(({ tab, label }) => (
              <NavLink
                key={tab}
                end={tab === "overview"}
                to={paths.board(tab)}
                className={tabClass}
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
        <p className="text-label-md text-muted-foreground">这里只能看。要改，到对话里告诉 Bot。</p>
      </div>
      {children}
    </Page>
  );
}

/** 还没接上的标签里显示的一句占位。 */
export function BoardPlaceholder() {
  return <p className="text-body-sm text-muted-foreground">还没有内容。</p>;
}
