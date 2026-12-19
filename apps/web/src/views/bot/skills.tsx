/**
 * Bot 设置里「自己的技能」一节（D4）：列出这个 Bot 自己的技能（名称和说明），点一行进看板里的详情，标题旁链接到看板的「技能」。
 * 只读，没有新建、导入、删除。
 *
 * 这一节嵌在「设置」标签（D1 的 `settings.tsx`）里，只接收数据：技能列表由 Bot 页（`pages/bot.tsx`）取好、只留这个 Bot 自己的再交进来。
 */
import type { Skill } from "@minibot/protocol/api";
import { Link } from "react-router";
import { Icon } from "#components/graphics/icon.tsx";
import { Card, CardDescription, CardHeader, CardTitle } from "#components/ui/card.tsx";
import { usePaths } from "#lib/paths.ts";

/** 「自己的技能」一节要显示的：这个 Bot 自己的技能，还没取到时没有 `list`；没取到时 `error` 是原因。 */
export type OwnSkills = { list?: readonly Skill[] | undefined; error?: string | undefined };

/** 「自己的技能」一节。 */
export function BotSkillsSection({ list, error }: OwnSkills) {
  const paths = usePaths();
  return (
    <Card>
      <CardHeader>
        <CardTitle>自己的技能</CardTitle>
        <Link
          to={paths.board("skills")}
          className="ml-auto text-label-md text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          在看板里看全部技能
        </Link>
      </CardHeader>
      <CardDescription>要改，到「对话」里告诉它。</CardDescription>
      {error ? (
        <p className="text-body-sm text-destructive">没取到：{error}</p>
      ) : !list ? (
        <p className="text-body-sm text-muted-foreground">正在读取</p>
      ) : list.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          它还没有自己的技能。在对话里给它一个地址，或者让它把刚才的做法存成技能。
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {list.map((skill) => (
            <li key={skill.id}>
              <Link
                to={paths.skill(skill.id)}
                className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-accent"
              >
                <Icon name="skill" className="shrink-0 text-muted-foreground" />
                <span className="shrink-0 font-mono text-mono-md">{skill.name}</span>
                <span className="min-w-0 truncate text-body-sm text-muted-foreground">
                  {skill.description}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
