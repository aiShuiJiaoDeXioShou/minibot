/**
 * 可以一键复制的内容：加机器的命令、webhook 链接、加入密钥（DESIGN.md「可复制的内容」一条）。
 * 复制结果在按钮上原地显示两秒，不用 toast。
 */
import { useState } from "react";
import { Icon } from "#components/graphics/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { cn } from "#lib/utils.ts";

// server 只提供 HTTP（PRD 第 5 节），不在 localhost 打开时浏览器不给 navigator.clipboard，退回 execCommand。
async function writeClipboard(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text).then(() => true);
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  return ok;
}

/**
 * 等宽显示一段文字，右边一个复制按钮。`multiline` 时保留换行（多行命令），否则单行、可以横向滚动，不截断。
 */
export function CopyField({
  value,
  label = "复制",
  multiline = false,
  className,
}: {
  value: string;
  label?: string;
  multiline?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    const ok = await writeClipboard(value).catch(() => false);
    setState(ok ? "copied" : "failed");
    setTimeout(() => setState("idle"), 2000);
  };
  return (
    <div
      className={cn(
        "flex gap-2 rounded-md bg-muted py-2 pr-2 pl-3",
        multiline ? "items-start" : "items-center",
        className,
      )}
    >
      <pre className="min-w-0 flex-1 overflow-x-auto py-1 font-mono text-mono-md">{value}</pre>
      <Button variant="outline" size="sm" onClick={copy}>
        <Icon name={state === "copied" ? "check" : "copy"} />
        {state === "copied" ? "已复制" : state === "failed" ? "复制失败，请手动选中" : label}
      </Button>
    </div>
  );
}
