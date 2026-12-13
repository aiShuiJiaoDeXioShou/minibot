/**
 * 通过邀请链接注册 `/invite/:token`（PRD A-1），不用登录。先问 server 这条邀请还能不能用，
 * 不能用时显示它给的原因；能用时显示注册表单，注册成功就是登录了，进首页。
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { PLACEHOLDER_BOT_ID } from "@/components/layout.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ApiFailure, errorText } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";
import { usePaths } from "@/lib/paths.ts";
import { inviteQuery, useAcceptInvite } from "@/lib/queries/account.ts";
import { EntryWait } from "@/pages/gate.tsx";
import { EntryCard, LoginView } from "@/views/onboarding.tsx";

/** 邀请注册页。 */
export function InvitePage() {
  const { token = "" } = useParams();
  const paths = usePaths();
  const navigate = useNavigate();
  const client = useQueryClient();
  const invite = useQuery(inviteQuery(token));
  const accept = useAcceptInvite(token);
  if (!invite.data) return <EntryWait error={invite.error} onRetry={() => void invite.refetch()} />;
  if (!invite.data.valid)
    return (
      <EntryCard
        botId={PLACEHOLDER_BOT_ID}
        mood="sad"
        title="这条邀请用不了"
        description={invite.data.reason}
      >
        <Button asChild variant="outline" className="self-center">
          <Link to={paths.home}>已经有账号，去登录</Link>
        </Button>
      </EntryCard>
    );
  return (
    <LoginView
      mode="invite"
      hostBotId={PLACEHOLDER_BOT_ID}
      error={accept.error ? errorText(accept.error) : undefined}
      pending={accept.isPending}
      onSubmit={(account) =>
        accept.mutate(account, {
          onSuccess: () => void navigate(paths.home),
          // 410 是邀请在打开页面之后失效了（过期，或刚被别人用掉）：重新问一遍，页面换成失效的说明。
          onError: (error) => {
            if (error instanceof ApiFailure && error.status === 410)
              void client.invalidateQueries({ queryKey: keys.invite(token) });
          },
        })
      }
    />
  );
}
