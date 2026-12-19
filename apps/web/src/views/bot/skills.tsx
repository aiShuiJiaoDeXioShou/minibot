/**
 * Bot 设置里「自己的技能」一节（D4）：列出这个 Bot 自己的技能（名称和说明），点一行进看板里的详情，标题旁链接到看板的「技能」。
 * 只读，没有新建、导入、删除。
 *
 * 这一节自己从 `lib/skills/queries.ts` 取数据：它嵌在「设置」标签（D1 的 `settings.tsx`）里，那边只传 `bot`。
 * 界面部分是只收数据的 `BotSkillsList`。
 */
import type { Bot, Skill } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Icon } from "#components/graphics/icon.tsx";
import { Card, CardDescription, CardHeader, CardTitle } from "#components/ui/card.tsx";
import { errorText } from "#lib/api.ts";
import { usePaths } from "#lib/paths.ts";
import { skillQueries } from "#lib/skills/queries.ts";

/**
 * 「自己的技能」一节的界面。
 * @param props.skills 这个 Bot 自己的技能；还没取到时不传
 * @param props.error 没取到时的原因
 */
function BotSkillsList({
  skills,
  error,
}: {
  skills?: readonly Skill[] | undefined;
  error?: string | undefined;
}) {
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
      ) : !skills ? (
        <p className="text-body-sm text-muted-foreground">正在读取</p>
      ) : skills.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          它还没有自己的技能。在对话里给它一个地址，或者让它把刚才的做法存成技能。
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {skills.map((skill) => (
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

/**
 * 「自己的技能」一节：取全部技能，只留这个 Bot 自己的。
 * @param props.bot 这个 Bot
 */
export function BotSkillsSection({ bot }: { bot: Bot }) {
  const skills = useQuery(skillQueries.list());
  return (
    <BotSkillsList
      skills={skills.data?.filter((s) => s.owner.kind === "bot" && s.owner.botId === bot.id)}
      error={skills.isError && !skills.data ? errorText(skills.error) : undefined}
    />
  );
}
