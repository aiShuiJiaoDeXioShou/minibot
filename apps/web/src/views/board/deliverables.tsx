/**
 * 看板「成果」（D2，PRD F-5）：全团队最近交付的文件，按「今天 / 本周 / 更早」分组，写明是哪个 Bot 交付的，能下载、预览、跳回消息，不能删除。
 * 一次显示 50 条，底部「再显示 50 条」接着取。只接收数据和回调。
 */
import type { Bot, Deliverable } from "@minibot/protocol/api";
import { DeliverableList, type DeliverableWhere } from "#components/files/deliverable-list.tsx";
import { EmptyState, PLACEHOLDER_BOT_ID } from "#components/layout/layout.tsx";
import { Button } from "#components/ui/button.tsx";

/** 往下接着取的状态。`error` 是上一次没取到的原因。 */
export type MoreDeliverables = {
  hasMore: boolean;
  loading: boolean;
  error?: string | undefined;
  onLoad: () => void;
};

/**
 * 「成果」标签的内容。
 * @param props.items 已经取到的成果，最新的在前
 * @param props.bots 全部 Bot，按 id 查交付它的是谁
 * @param props.timezone 团队默认时区，分组按它算
 * @param props.where 每一份在哪个对话、跳到哪里
 */
export function BoardDeliverablesView({
  items,
  bots,
  now,
  timezone,
  where,
  more,
}: {
  items: readonly Deliverable[];
  bots: ReadonlyMap<string, Bot>;
  now: number;
  timezone: string;
  where: (item: Deliverable) => DeliverableWhere;
  more: MoreDeliverables;
}) {
  if (items.length === 0)
    return (
      <EmptyState botId={PLACEHOLDER_BOT_ID} title="还没有成果">
        在对话里让 Bot 把报告或数据写成文件交给你。
      </EmptyState>
    );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <DeliverableList items={items} now={now} timezone={timezone} bots={bots} where={where} />
      {more.hasMore && (
        <div className="flex flex-col items-center gap-2">
          {more.error && (
            <p role="alert" className="text-label-sm text-destructive">
              没有取到：{more.error}
            </p>
          )}
          <Button variant="outline" size="sm" disabled={more.loading} onClick={more.onLoad}>
            {more.loading ? "正在读取" : more.error ? "重试" : "再显示 50 条"}
          </Button>
        </div>
      )}
    </div>
  );
}
