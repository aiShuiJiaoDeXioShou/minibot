/**
 * 设置页里的「浏览器通知」一节（D3）：每个成员自己打开（要浏览器授权），只存在这个浏览器里。网页不在前台时，
 * Bot 做完一次任务、例行任务有了结果、有一张等人填的凭证卡片，弹一条系统通知。默认关闭。
 */
import { Card, CardDescription, CardTitle } from "@/components/ui/card.tsx";

/** 「浏览器通知」一节。开关存在浏览器里，不经 server，所以不收参数。 */
export function NotificationSettings() {
  // shortcut: D3 接上开关、浏览器授权和存在这个浏览器里的设置。
  return (
    <Card className="gap-4">
      <div className="space-y-1">
        <CardTitle>浏览器通知</CardTitle>
        <CardDescription>只影响这台电脑上的这个浏览器。</CardDescription>
      </div>
      <p className="text-body-sm text-muted-foreground">还没有内容。</p>
    </Card>
  );
}
