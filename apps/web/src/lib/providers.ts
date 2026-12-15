/**
 * 模型 provider 列表的排序和筛选（PRD M-5）。pi 列出的 provider 有四十多个，设置页和首次访问都要让人快速找到要接入的那一个。
 * 只是不依赖 React 的纯函数，给 `views/settings.tsx` 和 `views/onboarding.tsx` 共用。
 */
import type { Provider } from "@minibot/protocol/api";

/**
 * 已接入的排在前面，其余保持 server 给的顺序（按名称排好的）。
 */
export function sortProviders(providers: readonly Provider[]): Provider[] {
  return providers.toSorted((a, b) => Number(b.connected) - Number(a.connected));
}

/**
 * 按输入的文字筛选：名称或 id 里包含它就算（不区分大小写，不算首尾空白，忽略空格）。没有输入时全部保留。
 */
export function filterProviders(providers: readonly Provider[], query: string): Provider[] {
  const wanted = query.trim().toLowerCase().replaceAll(" ", "");
  if (!wanted) return [...providers];
  return providers.filter((p) =>
    [p.name, p.id].some((s) => s.toLowerCase().replaceAll(" ", "").includes(wanted)),
  );
}

/**
 * 某个模型（`provider/id`）现在能不能选：它所属的 provider 已接入，并且列出了这个模型。
 * 选了它的 Bot 在 provider 退出后不会被改掉（PRD M-5），这时界面要说明它现在用不了。
 */
export function modelAvailable(providers: readonly Provider[], model: string): boolean {
  return providers.some((p) => p.connected && p.models.includes(model));
}
