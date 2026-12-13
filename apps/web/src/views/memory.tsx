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
import { useAction } from "@/lib/use-action.ts";

/**
 * @param props.text server 上现在的内容。它变了而这边没有改动时，输入框跟着换成新的；这边有没保存的改动时保留改动，
 *   并提示保存会盖掉别人刚存的内容
 * @param props.onSave 保存草稿。返回 Promise 时等它结束才显示「已保存」，被拒绝时显示它的原因
 */
export function MemoryView({
  text,
  onSave,
}: {
  text: string;
  onSave: (text: string) => Promise<unknown> | void;
}) {
  // `base` 是草稿开始改时 server 上的内容，用来分清「我改了」和「别人改了」。
  const [base, setBase] = useState(text);
  const [draft, setDraft] = useState(text);
  const [overwritten, setOverwritten] = useState(false);
  const save = useAction(onSave);
  if (text !== base) {
    setBase(text);
    if (draft === base) setDraft(text);
    else setOverwritten(draft !== text);
  }
  const dirty = draft !== text;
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
          placeholder="还没有内容。写下希望每个 Bot 都知道的事，例如：改配置之前先备份原文件。"
          onChange={(e) => {
            setDraft(e.target.value);
            save.reset();
          }}
          className="min-h-96 border-0 px-0 font-mono text-mono-md focus-visible:ring-0"
        />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <FieldHint>
            {formatBytes(new TextEncoder().encode(draft).length)}，每次任务都会整份带上
          </FieldHint>
          <div className="flex items-center gap-3">
            {save.error && <FieldHint error>没有保存：{save.error}</FieldHint>}
            {!save.error && dirty && overwritten && (
              <FieldHint error>别人刚保存过这份内容，现在保存会盖掉他的改动。</FieldHint>
            )}
            {save.done && !dirty && (
              <span className="text-label-sm text-muted-foreground">
                已保存，下一次任务开始生效
              </span>
            )}
            <Button
              disabled={!dirty || save.pending}
              onClick={async () => {
                if (await save.run(draft)) setOverwritten(false);
              }}
            >
              保存
            </Button>
          </div>
        </div>
      </Card>
    </Page>
  );
}
