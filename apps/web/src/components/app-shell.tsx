/** 全站的外框：左边固定宽度的侧栏，右边是当前页面。Bot 列表和群聊列表等接口有了再加进侧栏。 */
import { NavLink, Outlet } from "react-router";
import { Icon, type IconName } from "@/components/icon.tsx";

const links = [
  { to: "/machines", label: "机器", icon: "machine" },
  { to: "/memory", label: "团队记忆", icon: "memory" },
  { to: "/settings", label: "设置", icon: "settings" },
] satisfies { to: string; label: string; icon: IconName }[];

/** 侧栏加主区域，主区域渲染当前路由对应的页面。 */
export function AppShell() {
  return (
    <div className="flex h-dvh">
      <nav className="flex w-sidebar shrink-0 flex-col justify-end gap-0.5 border-r bg-sidebar p-2">
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            className="flex h-8 items-center gap-2 rounded-md px-2.5 text-label-lg hover:bg-accent aria-[current=page]:bg-accent"
          >
            <Icon name={link.icon} className="shrink-0" />
            {link.label}
          </NavLink>
        ))}
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
