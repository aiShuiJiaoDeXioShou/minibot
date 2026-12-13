/** 团队记忆页：查看和编辑提供给所有 Bot 的那份 Markdown（PRD K-1）。 */
import { useQuery } from "@tanstack/react-query";
import { LoadError, Loading } from "@/components/layout.tsx";
import { errorText } from "@/lib/api.ts";
import { memoryQuery, useSaveMemory } from "@/lib/queries/memory.ts";
import { MemoryView } from "@/views/memory.tsx";

/** 团队记忆页。别人保存后（`/ws` 的 `changed` 事件）这里会拿到新的内容，没保存的改动由界面保留。 */
export function MemoryPage() {
  const memory = useQuery(memoryQuery);
  const save = useSaveMemory();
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
  return <MemoryView text={memory.data.text} onSave={(text) => save.mutateAsync(text)} />;
}
