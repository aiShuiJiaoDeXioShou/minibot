/**
 * 设置页里管理账号和加入密钥的几块：修改自己的密码、成员那一行的「生成重置链接」和「移除」、加入密钥的「更换」。
 * 和 `settings.tsx` 一样只接收数据和回调，正式页面和设计稿共用；修改类的回调返回 Promise，进行中和失败的原因在原地显示，
 * 确认弹窗等结果出来再关。
 */
import { type SubmitEvent, useState } from "react";
import { CopyField } from "@/components/copy-field.tsx";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { FieldHint, Input, Label } from "@/components/ui/input.tsx";
import { formatTime } from "@/lib/format.ts";
import { newPasswordProblems } from "@/lib/password.ts";
import { useAction } from "@/lib/use-action.ts";
import type { Member } from "@minibot/protocol/api";
import { zh } from "@/lib/spacing.ts";

/** 已经生成的一条重置链接：给谁的、完整的链接、失效的时间。 */
export type ResetLink = { memberId: string; link: string; expiresAt: number };

/**
 * 「修改密码」卡片：现在的密码、新密码、再输一次。成功后清空并写「已改好」；别的浏览器上的登录随之失效，这里写明。
 * @param props.onChange 改密码；现在的密码不对时被拒绝，原因显示在按钮旁边
 */
export function PasswordCard({
  onChange,
}: {
  onChange: (body: { current: string; password: string }) => Promise<unknown> | void;
}) {
  const [draft, setDraft] = useState({ current: "", password: "", again: "" });
  const [tried, setTried] = useState(false);
  const change = useAction(onChange);
  const problems = {
    current: draft.current ? undefined : "填写现在的密码",
    ...newPasswordProblems(draft.password, draft.again),
  };
  const show = (message?: string) => (tried ? message : undefined);
  const edit = (patch: Partial<typeof draft>) => {
    setDraft({ ...draft, ...patch });
    change.reset();
  };
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    setTried(true);
    if (change.pending || Object.values(problems).some(Boolean)) return;
    if (await change.run({ current: draft.current, password: draft.password })) {
      setDraft({ current: "", password: "", again: "" });
      setTried(false);
    }
  };
  const field = (key: keyof typeof draft, id: string, label: string, autoComplete: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        autoComplete={autoComplete}
        value={draft[key]}
        aria-invalid={Boolean(show(problems[key]))}
        onChange={(e) => edit({ [key]: e.target.value })}
        className="md:w-80"
      />
      {show(problems[key]) && <FieldHint error>{problems[key]}</FieldHint>}
    </div>
  );
  return (
    <Card className="gap-4">
      <div className="space-y-1">
        <CardTitle>修改密码</CardTitle>
        <CardDescription>
          改好之后，你在别的浏览器和电脑上的登录都会失效，要用新密码重新登录；这里不受影响。
        </CardDescription>
      </div>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        {field("current", "pw-current", "现在的密码", "current-password")}
        {field("password", "pw-new", "新密码", "new-password")}
        {field("again", "pw-again", "再输一次新密码", "new-password")}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" disabled={change.pending}>
            修改密码
          </Button>
          {change.error && <FieldHint error>没有改成：{change.error}</FieldHint>}
          {change.done && <span className="text-label-sm text-muted-foreground">已改好</span>}
        </div>
      </form>
    </Card>
  );
}

/**
 * 成员列表里别的成员那一行右边的两个操作：「生成重置链接」和「移除」。自己那一行不用它（不能给自己生成，也不能移除自己）。
 * 生成的链接显示在这一行下面，由外层记着（`reset`），离开这一页后不能再查看。
 * @param props.reset 给这个成员生成过的链接；没有时不显示
 * @param props.onReset 生成一条重置链接；之前给这个成员生成的、还没用过的随之作废
 * @param props.onRemove 移除这个成员；成功后这一行从列表里消失
 */
export function MemberActions({
  member,
  reset,
  now,
  onReset,
  onRemove,
}: {
  member: Member;
  reset: ResetLink | undefined;
  now: number;
  onReset: () => Promise<unknown> | void;
  onRemove: () => Promise<unknown> | void;
}) {
  const [confirming, setConfirming] = useState(false);
  const create = useAction(onReset);
  const remove = useAction(onRemove);
  return (
    <>
      <span className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          aria-label={zh`给${member.name}生成重置密码的链接`}
          disabled={create.pending}
          onClick={() => void create.run()}
        >
          {reset ? "重新生成重置链接" : "生成重置链接"}
        </Button>
        <Button
          variant="destructive"
          size="sm"
          aria-label={zh`移除${member.name}`}
          onClick={() => setConfirming(true)}
        >
          移除
        </Button>
      </span>
      {(create.error || reset) && (
        <div className="flex min-w-0 basis-full flex-col gap-1.5 pl-11">
          {create.error && <FieldHint error>没有生成：{create.error}</FieldHint>}
          {reset && (
            <>
              <CopyField value={reset.link} label="复制链接" />
              <FieldHint>
                {zh`发给${member.name}`}，打开后设新密码就能登录。{formatTime(reset.expiresAt, now)}{" "}
                前有效，只能用一次；之前给这个成员生成的已经作废。离开这一页后不能再查看。
              </FieldHint>
            </>
          )}
        </div>
      )}
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          remove.reset();
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>移除「{member.name}」？</AlertDialogTitle>
          <AlertDialogDescription>
            {member.email}{" "}
            的账号会被删除，登录立即失效，打开着的网页会回到登录页；这个成员生成的、还没用过的邀请链接和重置链接一起作废。在对话里说过的话会留着，显示成「已离开的成员」。要再加入，需要重新邀请。
          </AlertDialogDescription>
          {remove.error && <FieldHint error>没有移除：{remove.error}</FieldHint>}
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.pending}
              onClick={(e) => {
                // 等结果出来再关：失败时原因要显示在这个弹窗里。成功后这一行会从列表里消失。
                e.preventDefault();
                void remove.run().then((ok) => ok && setConfirming(false));
              }}
            >
              移除这个成员
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * 加入密钥下面的「更换」。加入密钥来自 server 的环境变量时不能更换，换成一行说明。
 * @param props.fromEnv 加入密钥来自环境变量 `MINIBOT_JOIN_KEY`
 * @param props.onRotate 生成一把新的并立刻生效；成功后外层的设置里就是新的那一把
 */
export function JoinKeyRotate({
  fromEnv,
  onRotate,
}: {
  fromEnv: boolean;
  onRotate: () => Promise<unknown> | void;
}) {
  const [confirming, setConfirming] = useState(false);
  const rotate = useAction(onRotate);
  if (fromEnv)
    return (
      <FieldHint>
        这把加入密钥来自 server 的环境变量 MINIBOT_JOIN_KEY，不能在这里更换。要换，改 server
        的环境变量后重启 server。
      </FieldHint>
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
          更换加入密钥
        </Button>
        {rotate.done && !confirming && (
          <span className="text-label-sm text-muted-foreground">
            已更换。记得到每台机器上换成新的。
          </span>
        )}
      </div>
      <Dialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          if (open) rotate.reset();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>更换加入密钥？</DialogTitle>
            <DialogDescription>会生成一把新的，旧的立刻不能再用来加入。</DialogDescription>
          </DialogHeader>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-body-sm">
            <li>已经连着的机器不受影响，照常工作。</li>
            <li>
              但它们下次重新连接时（runner 重启、server
              重启、网络断过）必须用新密钥，否则会被拒绝，并且不再自动重连。
            </li>
            <li>
              所以更换之后，要到每台机器上换成新的密钥：装成服务的改{" "}
              <code className="font-mono">/etc/minibot/minibot-runner.env</code> 里的
              MINIBOT_JOIN_KEY 再重启服务，直接运行的换掉 --key 后重新启动。
            </li>
            <li>主机不用管，server 会让它用新的。</li>
          </ul>
          {rotate.error && <FieldHint error>没有更换：{rotate.error}</FieldHint>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              取消
            </Button>
            <Button
              disabled={rotate.pending}
              onClick={() => void rotate.run().then((ok) => ok && setConfirming(false))}
            >
              更换加入密钥
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
