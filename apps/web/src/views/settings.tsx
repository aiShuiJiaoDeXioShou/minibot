/**
 * 设置页：模型（PRD M-3、M-5）、团队的默认时区和加入密钥（R-3、D-5）、成员与邀请（A-1）、外观。
 * 接入模型的弹窗由外层控制（它要和 server 来回传 pi 的提问），这里只交出「要接入哪个 provider」。
 */
import type { ReactNode } from "react";
import { MemberAvatar } from "@/components/bot-avatar.tsx";
import { CopyField } from "@/components/copy-field.tsx";
import { Page } from "@/components/layout.tsx";
import { ModelSelect } from "@/components/model-select.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardDescription, CardTitle } from "@/components/ui/card.tsx";
import { FieldHint, Label } from "@/components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import type { Member, Provider } from "@/lib/model.ts";
import { setTheme, type Theme, useTheme } from "@/lib/theme.ts";
import { cn } from "@/lib/utils.ts";

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-4">
      <div className="space-y-1">
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </div>
      {children}
    </Card>
  );
}

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

/** 外观切换：跟随系统、浅色、深色。选择存在这台电脑的浏览器里。 */
export function ThemePicker() {
  const theme = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label="外观"
      className="inline-flex gap-0.5 rounded-full bg-muted p-0.75"
    >
      {THEMES.map((t) => (
        <button
          key={t.value}
          type="button"
          role="radio"
          aria-checked={theme === t.value}
          onClick={() => setTheme(t.value)}
          className={cn(
            "h-7 cursor-pointer rounded-full px-3 text-label-md font-medium text-muted-foreground",
            theme === t.value && "bg-card text-foreground ring-1 ring-border",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * @param props.inviteLink 已经生成的邀请链接；没有时显示「生成邀请链接」按钮
 * @param props.onConnect 要接入某个 provider，参数是 provider id；外层打开接入弹窗
 */
export function SettingsView({
  providers,
  defaultModel,
  timezone,
  timezones,
  joinKey,
  members,
  inviteLink,
  onConnect,
  onDisconnect,
  onDefaultModel,
  onTimezone,
  onInvite,
}: {
  providers: readonly Provider[];
  defaultModel: string | undefined;
  timezone: string;
  timezones: readonly string[];
  joinKey: string;
  members: readonly Member[];
  inviteLink: string | undefined;
  onConnect: (providerId: string) => void;
  onDisconnect: (providerId: string) => void;
  onDefaultModel: (model: string) => void;
  onTimezone: (timezone: string) => void;
  onInvite: () => void;
}) {
  const sorted = providers.toSorted((a, b) => Number(b.connected) - Number(a.connected));
  const anyConnected = providers.some((p) => p.connected);
  return (
    <Page narrow title="设置">
      <Section
        title="模型"
        description="凭证只保存在 server 上，机器上的 Bot 调用模型时都经 server 转发。"
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="default-model">默认模型</Label>
          {anyConnected ? (
            <ModelSelect
              id="default-model"
              providers={providers}
              value={defaultModel}
              onChange={(m) => m && onDefaultModel(m)}
            />
          ) : (
            <FieldHint>先在下面接入一个 provider。</FieldHint>
          )}
          <FieldHint>没有单独选模型的 Bot 都用它。</FieldHint>
        </div>
        <ul className="flex flex-col divide-y rounded-lg border">
          {sorted.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-label-lg">
                  {p.name}
                  {p.connected && (
                    <Badge variant="success">
                      <i className="size-1.5 rounded-full bg-current" />
                      已接入
                    </Badge>
                  )}
                </span>
                <span className="block text-label-sm text-muted-foreground">
                  {p.auth.map((a) => (a === "apiKey" ? "API key" : "账号登录")).join(" 或 ")} ·{" "}
                  {p.models.length} 个模型
                </span>
              </span>
              {p.connected ? (
                <Button variant="destructive" size="sm" onClick={() => onDisconnect(p.id)}>
                  退出
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => onConnect(p.id)}>
                  接入
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="团队">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="timezone">默认时区</Label>
          <Select value={timezone} onValueChange={onTimezone}>
            <SelectTrigger id="timezone" className="md:w-80">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {timezones.map((tz) => (
                <SelectItem key={tz} value={tz}>
                  {tz}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldHint>例行任务没写时区时用它。</FieldHint>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-label-md text-muted-foreground">加入密钥</span>
          <CopyField value={joinKey} />
          <FieldHint>全团队共用一把。拿到它的机器都能加入，不要发到公开的地方。</FieldHint>
        </div>
      </Section>

      <Section title="成员" description="所有成员权限相同，都可以管理机器、Bot 和团队记忆。">
        <ul className="flex flex-col gap-1">
          {members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-1">
              <MemberAvatar name={m.name} size={32} />
              <span className="min-w-0">
                <span className="block text-label-lg">{m.name}</span>
                <span className="block text-label-sm text-muted-foreground">{m.email}</span>
              </span>
            </li>
          ))}
        </ul>
        {inviteLink ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-label-md text-muted-foreground">邀请链接</span>
            <CopyField value={inviteLink} label="复制链接" />
            <FieldHint>
              发给要加入的人，打开后填邮箱和密码就能注册。链接 7 天内有效，只能用一次。
            </FieldHint>
          </div>
        ) : (
          <Button variant="outline" className="self-start" onClick={onInvite}>
            生成邀请链接
          </Button>
        )}
      </Section>

      <Section title="外观" description="只影响这台电脑上的这个浏览器。">
        <ThemePicker />
      </Section>
    </Page>
  );
}
