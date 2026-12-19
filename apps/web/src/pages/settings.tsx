/**
 * 设置页：接入模型、选默认模型、默认时区、加入密钥（含更换）、成员和邀请、重置链接和移除成员、修改密码
 * （PRD M-3、M-5、R-3、D-5、A-1、A-2）。
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { ModelLoginDialog } from "#components/models/model-login.tsx";
import { errorText } from "#lib/errors.ts";
import { paths } from "#lib/paths.ts";
import { fileQueries } from "#lib/files/queries.ts";
import {
  accountQueries,
  useChangePassword,
  useCreateInvite,
  useCreateReset,
  useRemoveMember,
} from "#lib/account/queries.ts";
import {
  settingsQueries,
  useDisconnectProvider,
  useRotateJoinKey,
  useUpdateSettings,
} from "#lib/settings/queries.ts";
import { botQueries } from "#lib/bots/queries.ts";
import { commonTimezones } from "#lib/text/timezones.ts";
import { useModelLogin } from "#lib/settings/use-model-login.ts";
import { useNow } from "#lib/use-now.ts";
import type { ResetLink } from "#views/settings/account.tsx";
import { SettingsView } from "#views/settings/settings.tsx";

// 浏览器认识的全部 IANA 时区名。有的浏览器不列 UTC，补上。
const TIMEZONES = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];
const BROWSER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

// 一个分组依赖的请求里有没取到的：交给界面显示原因和「重试」。都还在取时没有原因。
function waiting(...queries: UseQueryResult[]) {
  const failed = queries.find((q) => q.isError);
  return {
    error: failed && errorText(failed.error),
    onRetry: () => {
      for (const q of queries) if (q.isError) void q.refetch();
    },
  };
}

/** 设置页。邀请链接和重置链接由网页用当前地址拼，只在生成它的这一页上看得到。 */
export function SettingsPage() {
  const now = useNow(false);
  const settings = useQuery(settingsQueries.settings());
  const providers = useQuery(settingsQueries.providers());
  const members = useQuery(accountQueries.members());
  const bots = useQuery(botQueries.list());
  const update = useUpdateSettings();
  const disconnect = useDisconnectProvider();
  const invite = useCreateInvite();
  const session = useQuery(accountQueries.session());
  const changePassword = useChangePassword();
  const createReset = useCreateReset();
  const removeMember = useRemoveMember();
  const rotateJoinKey = useRotateJoinKey();
  // 每个成员只留最新生成的那一条：之前的已经被 server 作废了。
  const [resets, setResets] = useState<ResetLink[]>([]);
  const login = useModelLogin(providers.data);
  const timezone = settings.data?.timezone;
  const usage = useQuery(fileQueries.usage());
  return (
    <>
      <SettingsView
        models={
          settings.data && providers.data && bots.data
            ? {
                data: {
                  providers: providers.data,
                  defaultModel: settings.data.defaultModel,
                  bots: bots.data,
                },
              }
            : waiting(settings, providers, bots)
        }
        team={
          settings.data && timezone
            ? {
                data: {
                  timezone,
                  // server 上存的时区这个浏览器不一定认识，不在列表里时补上，否则下拉框显示不出当前值。
                  timezones: TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES],
                  commonTimezones: commonTimezones(timezone, BROWSER_TIMEZONE),
                  joinKey: settings.data.joinKey,
                  joinKeyFromEnv: settings.data.joinKeyFromEnv === true,
                  fileBytes: usage.data?.bytes,
                },
              }
            : waiting(settings)
        }
        members={members.data ? { data: members.data } : waiting(members)}
        meId={session.data?.state === "signedIn" ? session.data.member.id : ""}
        resets={resets}
        invite={
          invite.data && {
            link: location.origin + paths("").invite(invite.data.token),
            expiresAt: invite.data.expiresAt,
          }
        }
        now={now}
        onConnect={(providerId) => login.start(providerId)}
        onDisconnect={(providerId) => disconnect.mutateAsync(providerId)}
        onDefaultModel={(defaultModel) => update.mutateAsync({ defaultModel })}
        onTimezone={(tz) => update.mutateAsync({ timezone: tz })}
        onInvite={() => invite.mutateAsync()}
        onChangePassword={(body) => changePassword.mutateAsync(body)}
        onReset={async (memberId) => {
          const reset = await createReset.mutateAsync(memberId);
          const link = location.origin + paths("").reset(reset.token);
          setResets((all) => [
            ...all.filter((r) => r.memberId !== memberId),
            { memberId, link, expiresAt: reset.expiresAt },
          ]);
        }}
        onRemove={(memberId) => removeMember.mutateAsync(memberId)}
        onRotateJoinKey={() => rotateJoinKey.mutateAsync()}
      />
      <ModelLoginDialog
        provider={login.provider}
        step={login.step}
        onAnswer={login.answer}
        onRetry={login.retry}
        onClose={login.close}
      />
    </>
  );
}
