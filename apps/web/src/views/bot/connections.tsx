/**
 * Bot 设置里「自己的连接」一节（D5）：列出这个 Bot 自己的连接（名称、类型、状态），点一行进看板的「连接」并展开这一条。
 * 只读，不能填凭证、不能增删改。这一节嵌在设置页里，自己取连接列表（`lib/connections/queries.ts`）。
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Icon } from "#components/graphics/icon.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Card, CardHeader, CardTitle } from "#components/ui/card.tsx";
import { errorText } from "#lib/api.ts";
import { transportText } from "#lib/connections/connections.ts";
import { usePaths } from "#lib/paths.ts";
import { connectionQueries } from "#lib/connections/queries.ts";
import type { Bot } from "@minibot/protocol/api";
import { connectionAnchor, ConnectionStatusBadge } from "#views/board/connections.tsx";

/**
 * 「自己的连接」一节。
 * @param props.bot 这个 Bot
 */
export function BotConnectionsSection({ bot }: { bot: Bot }) {
  const paths = usePaths();
  const query = useQuery(connectionQueries.list());
  const own = (query.data ?? []).filter((c) => c.owner.kind === "bot" && c.owner.botId === bot.id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>自己的连接</CardTitle>
        <Link to={paths.board("connections")} className="ml-auto text-label-md text-brand">
          在看板里看全部连接
        </Link>
      </CardHeader>
      <p className="text-body-sm text-muted-foreground">要改，到「对话」里告诉它。</p>
      {query.isError ? (
        <p className="text-body-sm text-destructive">没有取到连接：{errorText(query.error)}</p>
      ) : !query.data ? null : own.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          它还没有自己的连接。在对话里告诉它要接哪个服务。
        </p>
      ) : (
        <ul className="-mx-4 divide-y border-t">
          {own.map((connection) => (
            <li key={connection.id}>
              <Link
                to={`${paths.board("connections")}#${connectionAnchor(connection.id)}`}
                className="flex min-w-0 items-center gap-2 px-4 py-2.5 hover:bg-accent"
              >
                <Icon name="plug" className="shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate font-mono text-mono-md">{connection.name}</span>
                <Badge variant="outline">{transportText(connection)}</Badge>
                <span className="ml-auto shrink-0">
                  <ConnectionStatusBadge status={connection.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
