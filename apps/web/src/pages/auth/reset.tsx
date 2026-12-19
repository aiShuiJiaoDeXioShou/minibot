/**
 * 用重置链接设新密码 `/reset/:token`（找回密码），不用登录。先问 server 这条链接还能不能用，
 * 不能用时显示它给的原因（不存在、用过、过期、作废）；能用时显示是给谁重置的和新密码表单，设好就是登录了，进首页。
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { PLACEHOLDER_BOT_ID } from "#components/layout/layout.tsx";
import { Button } from "#components/ui/button.tsx";
import { ApiFailure, errorText } from "#lib/errors.ts";
import { usePaths } from "#lib/paths.ts";
import { accountQueries, useAcceptReset } from "#lib/account/queries.ts";
import { EntryWait } from "./gate.tsx";
import { EntryCard } from "#views/auth/onboarding.tsx";
import { ResetPasswordView } from "#views/auth/reset-password.tsx";

/** 重置密码页。 */
export function ResetPage() {
  const { token = "" } = useParams();
  const paths = usePaths();
  const navigate = useNavigate();
  const client = useQueryClient();
  const reset = useQuery(accountQueries.reset(token));
  const accept = useAcceptReset(token);
  if (!reset.data) return <EntryWait error={reset.error} onRetry={() => void reset.refetch()} />;
  if (!reset.data.valid)
    return (
      <EntryCard
        botId={PLACEHOLDER_BOT_ID}
        mood="sad"
        title="这条重置链接用不了"
        description={reset.data.reason}
      >
        <Button asChild variant="outline" className="self-center">
          <Link to={paths.login}>去登录</Link>
        </Button>
      </EntryCard>
    );
  return (
    <ResetPasswordView
      member={reset.data.member}
      hostBotId={PLACEHOLDER_BOT_ID}
      error={accept.error ? errorText(accept.error) : undefined}
      pending={accept.isPending}
      onSubmit={(password) =>
        accept.mutate(password, {
          onSuccess: () => void navigate(paths.home),
          // 410 是链接在打开页面之后失效了（过期、被用掉、被新的作废）：重新问一遍，页面换成失效的说明。
          onError: (error) => {
            if (error instanceof ApiFailure && error.status === 410)
              void client.invalidateQueries({ queryKey: accountQueries.reset(token).queryKey });
          },
        })
      }
    />
  );
}
