/** 首页。现在只显示能不能连上 server；有了 Bot 列表后改成直接进入主机 Bot 的对话（PRD D-4）。 */
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";

/** 显示 server 的连接状态。 */
export function HomePage() {
  const health = useQuery({ queryKey: ["health"], queryFn: () => api<{ ok: boolean }>("/health") });
  return (
    <div className="mx-auto max-w-content p-6 text-muted-foreground">
      {health.isError ? "连不上 server，正在重连…" : health.data?.ok ? "server 在线" : "连接中…"}
    </div>
  );
}
