/**
 * 首页 `/`：直接进主机 Bot 的对话（PRD D-4）。主机上没有 Bot 时进第一个 Bot；一个 Bot 都没有时说明去哪新建。
 */
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router";
import { EmptyState, LoadError, Loading, PLACEHOLDER_BOT_ID } from "#components/layout/layout.tsx";
import { Button } from "#components/ui/button.tsx";
import { errorText } from "#lib/errors.ts";
import { usePaths } from "#lib/paths.ts";
import { botQueries } from "#lib/bots/queries.ts";
import { machineQueries } from "#lib/machines/queries.ts";

/** 首页：有 Bot 时跳到该进的那个 Bot，没有时显示空状态。 */
export function HomePage() {
  const paths = usePaths();
  const bots = useQuery(botQueries.list());
  const machines = useQuery(machineQueries.list());
  if (!bots.data || !machines.data) {
    const failed = [bots, machines].find((q) => q.isError);
    return failed ? (
      <LoadError
        what="Bot 列表"
        error={errorText(failed.error)}
        onRetry={() => void failed.refetch()}
      />
    ) : (
      <Loading />
    );
  }
  const hosts = new Set(machines.data.filter((m) => m.isHost).map((m) => m.id));
  const target =
    bots.data.find((b) => b.machineId !== undefined && hosts.has(b.machineId)) ?? bots.data[0];
  if (target) return <Navigate to={paths.bot(target.id)} replace />;
  return (
    <EmptyState botId={PLACEHOLDER_BOT_ID} title="还没有 Bot">
      Bot 建在机器上。到「机器」页给一台机器新建一个，就能在这里和它对话。
      <div className="mt-4">
        <Button asChild>
          <Link to={paths.machines}>去机器页</Link>
        </Button>
      </div>
    </EmptyState>
  );
}
