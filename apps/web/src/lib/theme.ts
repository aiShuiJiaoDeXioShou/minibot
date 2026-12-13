/**
 * 浅色、深色的手动切换。选择存在 localStorage，写到 `<html data-theme>` 上，index.css 按它切换 token；
 * 选「跟随系统」时去掉这个属性。模块加载时就套用上次的选择，避免页面先闪一下另一种颜色。
 */
import { useSyncExternalStore } from "react";

/** 外观的三种选择。 */
export type Theme = "system" | "light" | "dark";

const KEY = "minibot-theme";
const listeners = new Set<() => void>();

const read = (): Theme => {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
};

const apply = (theme: Theme) => {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = theme;
};

apply(read());

/** 切换外观并记住，所有用 `useTheme` 的组件一起更新。 */
export function setTheme(theme: Theme) {
  localStorage.setItem(KEY, theme);
  apply(theme);
  for (const listener of listeners) listener();
}

/** 当前选的外观。 */
export function useTheme() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, read);
}
