/**
 * 看板页（D6）：一页只读的总览，五个标签各有自己的地址（`routes.tsx`）。这里只按标签取数据、交给 `views/board/` 下对应的界面。
 */
import { useQuery } from "@tanstack/react-query";
import { LoadError, Loading } from "@/components/layout.tsx";
import { errorText } from "@/lib/api.ts";
import type { BoardTab } from "@/lib/paths.ts";
import { memoryQuery } from "@/lib/queries/memory.ts";
import { BoardConnectionsView } from "@/views/board/connections.tsx";
import { BoardDeliverablesView } from "@/views/board/deliverables.tsx";
import { BoardFrame } from "@/views/board/frame.tsx";
import { BoardMemoryView } from "@/views/board/memory.tsx";
import { BoardOverviewView } from "@/views/board/overview.tsx";
import { BoardSkillsView } from "@/views/board/skills.tsx";

function MemoryTab() {
  const memory = useQuery(memoryQuery);
  if (!memory.data)
    return memory.isError ? (
      <LoadError
        what="团队记忆"
        error={errorText(memory.error)}
        onRetry={() => void memory.refetch()}
      />
    ) : (
      <Loading />
    );
  return <BoardMemoryView memory={memory.data} />;
}

/**
 * 看板页。
 * @param props.tab 当前是哪个标签，由路由表按地址给
 */
export function BoardPage({ tab }: { tab: BoardTab }) {
  return (
    <BoardFrame>
      {tab === "overview" && <BoardOverviewView />}
      {tab === "memory" && <MemoryTab />}
      {tab === "skills" && <BoardSkillsView />}
      {tab === "connections" && <BoardConnectionsView />}
      {tab === "deliverables" && <BoardDeliverablesView />}
    </BoardFrame>
  );
}
