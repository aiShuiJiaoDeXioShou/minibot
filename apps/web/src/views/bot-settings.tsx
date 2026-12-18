/**
 * Bot 页的「设置」标签（PRD P-2、N-3、N-4、K-3）：名称、职责说明、选用的模型；所在机器只显示（D1 接上换机器）；
 * Bot 记忆只读；它自己的技能（D4）和连接（D5）只读，各在自己的文件里。表单的草稿是本地状态，点「保存」才交出去；
 * 保存和删除的结果在按钮旁原地显示。
 */
import { type SubmitEvent, useState } from "react";
import { BotAvatar } from "@/components/bot-avatar.tsx";
import { Markdown } from "@/components/markdown.tsx";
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
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { FieldHint, Input, Label, Textarea } from "@/components/ui/input.tsx";
import { formatTime } from "@/lib/format.ts";
import { nameProblem } from "@/lib/bot-form.ts";
import { modelAvailable } from "@/lib/providers.ts";
import { useAction } from "@/lib/use-action.ts";
import type { Bot, Machine, Provider } from "@minibot/protocol/api";
import { BotConnectionsSection } from "@/views/bot-connections.tsx";
import { BotSkillsSection } from "@/views/bot-skills.tsx";

/** 「设置」表单交出去的内容。`model` 为 `undefined` 表示用默认模型。 */
export type BotDraft = { name: string; prompt: string; model: string | undefined };

/**
 * 表单草稿只在第一次渲染时从 `bot` 取值：切换到另一个 Bot 时，外层要给 `key={bot.id}` 让它重新开始。
 * @param props.machine 它所在的机器；没有机器（D1）时不传
 * @param props.defaultModel 团队的默认模型，还没选时是 `undefined`
 * @param props.takenNames 其他 Bot 已经用掉的名称（名称全团队唯一）
 * @param props.routineCount 删除确认里说明会一起删掉几条例行任务；还不知道有几条时不传
 * @param props.now 显示 Bot 记忆的同步时间用的当前时刻
 * @param props.onSave 保存。返回 Promise 时等它结束才显示「已保存」，被拒绝时显示它的原因
 * @param props.onDelete 删除，约定同 `onSave`；成功后由外层跳走
 */
export function BotSettingsView({
  bot,
  machine,
  providers,
  defaultModel,
  takenNames,
  routineCount = 0,
  now,
  onSave,
  onDelete,
}: {
  bot: Bot;
  machine?: Machine;
  providers: readonly Provider[];
  defaultModel: string | undefined;
  takenNames: ReadonlySet<string>;
  routineCount?: number;
  now: number;
  onSave: (draft: BotDraft) => Promise<unknown> | void;
  onDelete: () => Promise<unknown> | void;
}) {
  const [draft, setDraft] = useState<BotDraft>({
    name: bot.name,
    prompt: bot.prompt,
    model: bot.model,
  });
  const [confirming, setConfirming] = useState(false);
  const save = useAction(onSave);
  const remove = useAction(onDelete);
  const name = draft.name.trim();
  const nameError = nameProblem(takenNames, name);
  const dirty = name !== bot.name || draft.prompt !== bot.prompt || draft.model !== bot.model;

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (nameError || !dirty || save.pending) return;
    void save.run({ ...draft, name });
  };
  const edit = (patch: Partial<BotDraft>) => {
    setDraft({ ...draft, ...patch });
    save.reset();
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-content flex-col gap-4 px-4 py-6 md:px-6">
        <Card>
          <form onSubmit={submit} className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
              <BotAvatar id={bot.id} size={56} mood={machine?.online ? "idle" : "offline"} />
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
              {/* shortcut: D1 在这里换成选机器（含「先不安排」），执行中不能换。 */}
              <span className="text-body-sm">
                {machine ? `${machine.name} · ${machine.os}` : "没有机器"}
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
                withDefault
                defaultModel={defaultModel}
                onChange={(model) => edit({ model })}
              />
              {draft.model && !modelAvailable(providers, draft.model) ? (
                <FieldHint error>
                  这个模型的 provider
                  没有接入，它现在调用不了模型。重新接入后照旧能用，也可以换一个。
                </FieldHint>
              ) : (
                <FieldHint>从 server 上已接入的模型里选，不选就用团队的默认模型。</FieldHint>
              )}
            </div>
            <div className="flex items-center justify-end gap-3">
              {save.error && <FieldHint error>没有保存：{save.error}</FieldHint>}
              {save.done && !dirty && (
                <span className="text-label-sm text-muted-foreground">已保存</span>
              )}
              <Button type="submit" disabled={!dirty || Boolean(nameError) || save.pending}>
                保存
              </Button>
            </div>
          </form>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Bot 记忆</CardTitle>
            <span className="ml-auto text-label-sm text-muted-foreground">
              {bot.memoryUpdatedAt
                ? `更新于 ${formatTime(bot.memoryUpdatedAt, now)}`
                : "还没有记过"}
            </span>
          </CardHeader>
          <p className="text-label-sm text-muted-foreground">
            机器本地的 <code className="font-mono">~/.minibot/bots/{bot.id}/memory.md</code>
            ，由它自己在任务里维护，每次任务都会读到。这里只能看，不能改。
          </p>
          {bot.memory.trim() ? (
            <Markdown text={bot.memory} />
          ) : (
            <p className="text-body-sm text-muted-foreground">它还没有记下任何东西。</p>
          )}
        </Card>
        <BotSkillsSection bot={bot} />
        <BotConnectionsSection bot={bot} />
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
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          remove.reset();
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>删除「{bot.name}」？</AlertDialogTitle>
          <AlertDialogDescription>
            它的对话和{routineCount > 0 && ` ${routineCount} 条`}
            例行任务会一起删除，不能恢复。机器上的操作日志和工作日志不受影响。
          </AlertDialogDescription>
          {remove.error && <FieldHint error>没有删除：{remove.error}</FieldHint>}
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.pending}
              onClick={(e) => {
                // 等删除有了结果再关：失败时原因要显示在这个弹窗里。成功后外层会跳走。
                e.preventDefault();
                void remove.run();
              }}
            >
              删除这个 Bot
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
