/**
 * Bot 页的「设置」标签（PRD N-3、N-4）：名称、职责说明、选用的模型；所在机器只显示、不能改。
 * 表单的草稿是本地状态，点「保存」才交出去；保存结果在按钮旁原地显示。
 */
import { type SubmitEvent, useState } from "react";
import { BotAvatar } from "@/components/bot-avatar.tsx";
import { ModelSelect } from "@/components/model-select.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardDescription, CardTitle } from "@/components/ui/card.tsx";
import { FieldHint, Input, Label, Textarea } from "@/components/ui/input.tsx";
import type { Bot, Machine, Provider } from "@/lib/model.ts";

/** 「设置」表单交出去的内容。`model` 为 `undefined` 表示用默认模型。 */
export type BotDraft = { name: string; prompt: string; model: string | undefined };

/**
 * 表单草稿只在第一次渲染时从 `bot` 取值：切换到另一个 Bot 时，外层要给 `key={bot.id}` 让它重新开始。
 * @param props.takenNames 其他 Bot 已经用掉的名称（名称全团队唯一）
 * @param props.routineCount 删除确认里说明会一起删掉几条例行任务
 */
export function BotSettingsView({
  bot,
  machine,
  providers,
  defaultModel,
  takenNames,
  routineCount,
  onSave,
  onDelete,
}: {
  bot: Bot;
  machine: Machine;
  providers: readonly Provider[];
  defaultModel: string;
  takenNames: ReadonlySet<string>;
  routineCount: number;
  onSave: (draft: BotDraft) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<BotDraft>({
    name: bot.name,
    prompt: bot.prompt,
    model: bot.model,
  });
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const name = draft.name.trim();
  const nameError = !name
    ? "名称不能为空"
    : takenNames.has(name)
      ? "这个名称已经被别的 Bot 用了"
      : undefined;
  const dirty = name !== bot.name || draft.prompt !== bot.prompt || draft.model !== bot.model;

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (nameError || !dirty) return;
    onSave({ ...draft, name });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };
  const edit = (patch: Partial<BotDraft>) => {
    setDraft({ ...draft, ...patch });
    setSaved(false);
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-content flex-col gap-4 px-4 py-6 md:px-6">
        <Card>
          <form onSubmit={submit} className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
              <BotAvatar id={bot.id} size={56} mood={machine.online ? "idle" : "offline"} />
              <p className="text-body-sm text-muted-foreground">
                头像由 Bot 自动生成，改名后不变。
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bot-name">名称</Label>
              <Input
                id="bot-name"
                value={draft.name}
                aria-invalid={Boolean(nameError)}
                onChange={(e) => edit({ name: e.target.value })}
              />
              {nameError && <FieldHint error>{nameError}</FieldHint>}
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-label-md text-muted-foreground">所在机器</span>
              <span className="text-body-sm">
                {machine.name} · {machine.os}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bot-prompt">职责说明</Label>
              <Textarea
                id="bot-prompt"
                value={draft.prompt}
                onChange={(e) => edit({ prompt: e.target.value })}
                placeholder="它负责什么、做事有什么要求。每次任务都会读到。"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bot-model">模型</Label>
              <ModelSelect
                id="bot-model"
                providers={providers}
                value={draft.model}
                defaultModel={defaultModel}
                onChange={(model) => edit({ model })}
              />
              <FieldHint>从 server 上已接入的模型里选，不选就用团队的默认模型。</FieldHint>
            </div>
            <div className="flex items-center justify-end gap-3">
              {saved && <span className="text-label-sm text-muted-foreground">已保存</span>}
              <Button type="submit" disabled={!dirty || Boolean(nameError)}>
                保存
              </Button>
            </div>
          </form>
        </Card>
        <Card className="flex-row flex-wrap items-center justify-between">
          <div className="space-y-1">
            <CardTitle>删除这个 Bot</CardTitle>
            <CardDescription>
              它的对话和例行任务会一起删除。机器上的操作日志和工作日志不受影响。
            </CardDescription>
          </div>
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            删除这个 Bot
          </Button>
        </Card>
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>删除「{bot.name}」？</AlertDialogTitle>
          <AlertDialogDescription>
            它的对话{routineCount > 0 && `和 ${routineCount} 条例行任务`}
            会一起删除，不能恢复。机器上的操作日志和工作日志不受影响。
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>删除这个 Bot</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
