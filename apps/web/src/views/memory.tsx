/**
 * 团队记忆（PRD K-1）：一份 Markdown，所有 Bot 每次任务都会读到。不限长度；显示当前大小，
 * 因为每次任务都整份带上，越长每次花的 token 越多。
 */
import { useState } from "react";
import { Page } from "@/components/layout.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { FieldHint, Textarea } from "@/components/ui/input.tsx";
import { formatBytes } from "@/lib/format.ts";

/**
 * 草稿只在第一次渲染时从 `text` 取值；外层换了内容（例如别人刚保存过）要给新的 `key`。
 * @param props.onSave 保存草稿
 */
export function MemoryView({ text, onSave }: { text: string; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState(text);
  const [saved, setSaved] = useState(false);
  const save = () => {
    onSave(draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };
  return (
    <Page
      narrow
      title="团队记忆"
      description="所有 Bot 每次任务都会读到这份内容：团队约定、巡检标准、联系人、哪些事要先问人。"
    >
      <Card className="gap-2">
        <Textarea
          aria-label="团队记忆"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setSaved(false);
          }}
          className="min-h-96 border-0 px-0 font-mono text-mono-md focus-visible:ring-0"
        />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <FieldHint>
            {formatBytes(new TextEncoder().encode(draft).length)}，每次任务都会整份带上
          </FieldHint>
          <div className="flex items-center gap-3">
            {saved && (
              <span className="text-label-sm text-muted-foreground">
                已保存，下一次任务开始生效
              </span>
            )}
            <Button onClick={save} disabled={draft === text}>
              保存
            </Button>
          </div>
        </div>
      </Card>
    </Page>
  );
}
