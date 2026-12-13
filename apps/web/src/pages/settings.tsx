/** 设置页：接入模型、选默认模型、默认时区、加入密钥、成员和邀请（PRD M-3、M-5、R-3、D-5、A-1）。 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ModelLoginDialog } from "@/components/model-login.tsx";
import { errorText } from "@/lib/api.ts";
import { paths } from "@/lib/paths.ts";
import { membersQuery, useCreateInvite } from "@/lib/queries/account.ts";
import {
  providersQuery,
  settingsQuery,
  useDisconnectProvider,
  useUpdateSettings,
} from "@/lib/queries/settings.ts";
import { useModelLogin } from "@/lib/use-model-login.ts";
import { useNow } from "@/lib/use-now.ts";
import { SettingsView } from "@/views/settings.tsx";

// 浏览器认识的全部 IANA 时区名。有的浏览器不列 UTC，补上。
const TIMEZONES = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];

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

/** 设置页。邀请链接由网页用当前地址拼，只在生成它的这一页上看得到。 */
export function SettingsPage() {
  const now = useNow(false);
  const settings = useQuery(settingsQuery);
  const providers = useQuery(providersQuery);
  const members = useQuery(membersQuery);
  const update = useUpdateSettings();
  const disconnect = useDisconnectProvider();
  const invite = useCreateInvite();
  const login = useModelLogin(providers.data);
  const timezone = settings.data?.timezone;
  return (
    <>
      <SettingsView
        models={
          settings.data && providers.data
            ? { data: { providers: providers.data, defaultModel: settings.data.defaultModel } }
            : waiting(settings, providers)
        }
        team={
          settings.data && timezone
            ? {
                data: {
                  timezone,
                  // server 上存的时区这个浏览器不一定认识，不在列表里时补上，否则下拉框显示不出当前值。
                  timezones: TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES],
                  joinKey: settings.data.joinKey,
                },
              }
            : waiting(settings)
        }
        members={members.data ? { data: members.data } : waiting(members)}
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
