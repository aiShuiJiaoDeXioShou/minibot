/**
 * 模型 provider 的列表（PRD M-5）：设置页和首次访问的「接入模型」共用。pi 列出的 provider 有四十多个，
 * 所以列表有固定的最大高度、自己滚动，上面有一个按名称筛选的输入框；已接入的排在最前面。
 * 每一行右边放什么由外层决定（`action`）。
 */
import { type ReactNode, useState } from "react";
import { Input } from "#components/ui/input.tsx";
import { filterProviders, sortProviders } from "#lib/settings/providers.ts";
import type { Provider } from "@minibot/protocol/api";

// 少于这个数量时不显示筛选框：一眼就能看完。
const FILTER_FROM = 8;

/**
 * @param props.label 筛选框的可读名称，也是它的占位文字
 * @param props.children 画一行的内容，参数是这一行的 provider；返回的内容放进 `<li>` 里
 */
export function ProviderList({
  providers,
  label = "按名称找 provider",
  children,
}: {
  providers: readonly Provider[];
  label?: string;
  children: (provider: Provider) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const shown = filterProviders(sortProviders(providers), query);
  return (
    <div className="flex flex-col gap-2">
      {providers.length >= FILTER_FROM && (
        <Input
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {shown.length > 0 ? (
        <ul className="flex max-h-80 flex-col divide-y overflow-y-auto rounded-lg border">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              {children(p)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 text-body-sm text-muted-foreground">
          没有名称里带「{query.trim()}」的 provider。
        </p>
      )}
    </div>
  );
}

/**
 * 没有任何网页接入方式的 provider（只能靠 server 上的环境变量或云厂商的凭证文件，如 Amazon Bedrock）在行尾显示的说明，
 * 代替「接入」按钮。
 */
export function ServerOnlyHint() {
  return (
    <span className="text-label-sm text-muted-foreground">只能在 server 上用环境变量配置</span>
  );
}
