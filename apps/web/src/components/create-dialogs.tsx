/**
 * 新建 Bot（PRD N-3）和新建群聊（C-1）的弹窗。只做表单和校验，创建交给外层。
 * 创建成功后弹窗自己关上；失败时留在原地，在按钮上方显示原因。
 * 弹窗关上后表单清空：内容放在只在打开时才挂载的子组件里。
 */
import { type SubmitEvent, useState } from "react";
import { BotAvatar } from "@/components/bot-avatar.tsx";
import { ModelSelect } from "@/components/model-select.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { FieldHint, Input, Label, Textarea } from "@/components/ui/input.tsx";
import { MachineSelect } from "@/components/machine-select.tsx";
import { initialMachine, NO_MACHINE } from "@/lib/bot-machine.ts";
import { nameProblem } from "@/lib/bot-form.ts";
import { useAction } from "@/lib/use-action.ts";
import type { Machine, Provider } from "@minibot/protocol/api";

/** 新建 Bot 时填的内容。`model` 为 `undefined` 表示用默认模型；`machineId` 为 `undefined` 表示先不安排。 */
type NewBotDraft = {
  name: string;
  prompt: string;
  model: string | undefined;
  machineId: string | undefined;
};

function NewBotForm({
  machines,
  machineId,
  providers,
  defaultModel,
  takenNames,
  onCreate,
  onClose,
}: {
  machines: readonly Machine[];
  machineId?: string;
  providers: readonly Provider[];
  defaultModel: string | undefined;
  takenNames: ReadonlySet<string>;
  onCreate: (draft: NewBotDraft) => Promise<unknown> | void;
  onClose: () => void;
}) {
  const create = useAction(onCreate);
  const [draft, setDraft] = useState({
    name: "",
    prompt: "",
    model: undefined as string | undefined,
    machine: initialMachine(machines, machineId),
  });
  const name = draft.name.trim();
  // 还没填名称时不报「不能为空」，只是不能提交。
  const nameError = name ? nameProblem(takenNames, name) : undefined;
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!name || nameError || create.pending) return;
    const { machine, ...rest } = draft;
    const created = await create.run({
      ...rest,
      name,
      machineId: machine === NO_MACHINE ? undefined : machine,
    });
    if (created) onClose();
  };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>新建 Bot</DialogTitle>
        <DialogDescription>
          Bot 是团队的成员，在你给它选的机器上干活，以后可以换。新建后自带一个对话。
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-bot-name">名称</Label>
        <div className="flex items-center gap-3">
          <BotAvatar id={name || "新 Bot"} size={40} />
          <Input
            id="new-bot-name"
            placeholder="例如：备份助手"
            value={draft.name}
            aria-invalid={Boolean(nameError)}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </div>
        <FieldHint error={Boolean(nameError)}>
          {nameError ?? "全团队唯一，在群聊里用 @名称 找它。"}
        </FieldHint>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-bot-prompt">职责说明</Label>
        <Textarea
          id="new-bot-prompt"
          placeholder="可以先空着，之后在对话里告诉它。例如：负责 /opt/backup 下的备份脚本和每晚的备份任务。"
          value={draft.prompt}
          onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-bot-model">模型</Label>
        <ModelSelect
          id="new-bot-model"
          providers={providers}
          value={draft.model}
          withDefault
          defaultModel={defaultModel}
          onChange={(model) => setDraft({ ...draft, model })}
        />
        <FieldHint>从 server 上已接入的模型里选，不选就用团队的默认模型。</FieldHint>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-bot-machine">在哪台机器上干活</Label>
        <MachineSelect
          id="new-bot-machine"
          machines={machines}
          value={draft.machine}
          onChange={(machine) => setDraft({ ...draft, machine })}
        />
        <FieldHint>以后可以在它的「设置」里换。</FieldHint>
      </div>
      {create.error && <FieldHint error>{create.error}</FieldHint>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={!name || Boolean(nameError) || create.pending}>
          新建 Bot
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * 新建 Bot 的弹窗。头像在填名字时实时预览；建好后头像由 Bot 的 id 决定，可能和预览不同。
 * @param props.machineId 预先选中的机器（从机器页某一行点进来时）；不给时选主机
 * @param props.defaultModel 团队的默认模型，还没选时是 `undefined`
 * @param props.onCreate 创建。返回 Promise 时等它结束才关弹窗，被拒绝时显示它的原因
 */
export function NewBotDialog({
  open,
  onOpenChange,
  ...form
}: Omit<Parameters<typeof NewBotForm>[0], "onClose"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && <NewBotForm {...form} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function NewChatForm({
  onCreate,
  onClose,
}: {
  onCreate: (name: string) => Promise<unknown> | void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const create = useAction(onCreate);
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!name.trim() || create.pending) return;
    if (await create.run(name.trim())) onClose();
  };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>新建群聊</DialogTitle>
        <DialogDescription>
          多个 Bot 一起干活的地方，用 @ 指定谁来做。全团队都能看到。
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-chat-name">名称</Label>
        <Input
          id="new-chat-name"
          placeholder="例如：巡检"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {create.error && <FieldHint error>{create.error}</FieldHint>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={!name.trim() || create.pending}>
          新建群聊
        </Button>
      </DialogFooter>
    </form>
  );
}

/** 新建群聊的弹窗。`onCreate` 的约定同 `NewBotDialog`。 */
export function NewChatDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (name: string) => Promise<unknown> | void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && <NewChatForm onCreate={onCreate} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
