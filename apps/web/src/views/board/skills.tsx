/**
 * 看板「技能」（D4）：分两部分列出团队共享的和各个 Bot 自己的技能；点开是详情（`/board/skills/:skillId`）：
 * frontmatter 里约定以外的字段、`SKILL.md` 正文（渲染成 Markdown）、文件清单，点文本文件看内容。
 * 没有新建、导入、修改、删除、导出的按钮（PRD S-7、原则 5）。
 *
 * 和别的 view 不同，这里的 `BoardSkillsView` 自己取数据：看板页（D6）和设计稿只渲染 `<BoardSkillsView />`，
 * 详情和列表共用这一个标签，按地址里有没有 `skillId` 分。界面部分是同文件里只收数据的 `SkillListView`、`SkillDetailView`（不导出）；
 * 设计稿往请求缓存里预先放好假数据（`design/skills.ts`），所以同一套代码也能在 `/design` 里看。
 */
import type { Bot, Skill, SkillDetail, SkillFile } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useParams } from "react-router";
import { BotAvatar } from "#components/graphics/bot-avatar.tsx";
import { Icon } from "#components/graphics/icon.tsx";
import {
  EmptyState,
  LoadError,
  Loading,
  NotFound,
  PLACEHOLDER_BOT_ID,
} from "#components/layout/layout.tsx";
import { Markdown } from "#components/markdown.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Button } from "#components/ui/button.tsx";
import { Card, CardTitle } from "#components/ui/card.tsx";
import { ApiFailure, errorText } from "#lib/api.ts";
import { formatTime } from "#lib/text/format.ts";
import { usePaths } from "#lib/paths.ts";
import { zh } from "#lib/text/spacing.ts";
import { useNow } from "#lib/use-now.ts";
import { botQueries } from "#lib/bots/queries.ts";
import { skillQueries } from "#lib/skills/queries.ts";
import {
  filesText,
  frontmatterFields,
  groupSkills,
  ownerText,
  sizeText,
} from "#lib/skills/skills.ts";
import { cn } from "#lib/utils.ts";

const botName = (bots: readonly Bot[] | undefined, id: string | undefined) =>
  id ? bots?.find((b) => b.id === id)?.name : undefined;

function SkillRow({
  skill,
  bots,
  now,
}: {
  skill: Skill;
  bots?: readonly Bot[] | undefined;
  now: number;
}) {
  const paths = usePaths();
  const by = botName(bots, skill.updatedBy);
  return (
    <Link
      to={paths.skill(skill.id)}
      className="-mx-2 flex flex-col gap-1 rounded-lg px-2 py-2 hover:bg-accent"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="skill" className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-mono text-mono-md">{skill.name}</span>
        <span className="ml-auto shrink-0 text-label-sm text-muted-foreground tabular-nums">
          {filesText(skill)}
        </span>
      </div>
      <p className="line-clamp-2 text-body-sm text-muted-foreground">{skill.description}</p>
      <p className="text-label-sm text-faint-foreground">
        {by ? zh`${by}装于` : "装于"} {formatTime(skill.updatedAt, now)}
      </p>
    </Link>
  );
}

function SkillCard({
  skills,
  bots,
  now,
}: {
  skills: readonly Skill[];
  bots?: readonly Bot[] | undefined;
  now: number;
}) {
  return (
    <Card className="gap-0 py-2">
      {skills.map((skill) => (
        <SkillRow key={skill.id} skill={skill} bots={bots} now={now} />
      ))}
    </Card>
  );
}

const groupTitle = "text-title";

/**
 * 技能列表：「团队共享」和「各个 Bot 自己的」两部分，后者每个 Bot 一小组。
 * @param props.bots Bot 列表，用来写分组的名称和「db-01 装于」；还没取到时不传
 * @param props.now 显示安装时间用的当前时刻
 */
function SkillListView({
  skills,
  bots,
  now,
}: {
  skills: readonly Skill[];
  bots?: readonly Bot[] | undefined;
  now: number;
}) {
  if (skills.length === 0)
    return (
      <EmptyState botId={PLACEHOLDER_BOT_ID} title="还没有技能">
        在对话里给 Bot 一个地址，或者让它把刚才的做法存成技能。
      </EmptyState>
    );
  const groups = groupSkills(skills, bots);
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className={groupTitle}>团队共享</h2>
        {groups.team.length > 0 ? (
          <SkillCard skills={groups.team} bots={bots} now={now} />
        ) : (
          <p className="text-body-sm text-muted-foreground">
            还没有团队共享的技能。装技能时跟 Bot 说「所有 Bot 都能用」，它会装成团队共享的。
          </p>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className={groupTitle}>各个 Bot 自己的</h2>
        {groups.bots.length === 0 && (
          <p className="text-body-sm text-muted-foreground">各个 Bot 都还没有自己的技能。</p>
        )}
        {groups.bots.map((group) => (
          <div key={group.botId} className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-label-md font-medium">
              <BotAvatar id={group.botId} size={20} />
              <span>{group.bot?.name ?? "已删除的 Bot"}</span>
            </div>
            <SkillCard skills={group.skills} bots={bots} now={now} />
          </div>
        ))}
      </section>
    </div>
  );
}

// 一个文件的内容，展开时才取。
function FileContent({ skillId, file }: { skillId: string; file: SkillFile }) {
  const content = useQuery({ ...skillQueries.file(skillId, file.path), enabled: file.text });
  const box =
    "max-h-120 overflow-auto border-t bg-muted px-3.5 py-2.5 font-mono text-mono-sm whitespace-pre-wrap break-words";
  if (!file.text)
    return (
      <p className={cn(box, "font-sans text-label-md text-muted-foreground")}>
        二进制文件，不显示内容。
      </p>
    );
  if (!content.data)
    return content.isError ? (
      <p className={cn(box, "font-sans text-label-md text-destructive")}>
        没取到：{errorText(content.error)}
      </p>
    ) : (
      <p className={cn(box, "font-sans text-label-md text-muted-foreground")}>正在读取</p>
    );
  return (
    <pre className={box}>
      {content.data.text ?? "二进制文件，不显示内容。"}
      {content.data.truncated && "\n\n只显示了前 1 MB。"}
    </pre>
  );
}

function FileRow({
  file,
  renderContent,
}: {
  file: SkillFile;
  renderContent: (file: SkillFile) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn(open && "-mx-2 overflow-hidden rounded-lg border bg-card")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2 py-1.5 text-left hover:text-foreground",
          open ? "px-2" : "",
        )}
      >
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          className="shrink-0 text-faint-foreground"
        />
        <span className="min-w-0 flex-1 truncate font-mono text-mono-md">{file.path}</span>
        <span className="shrink-0 text-label-sm text-muted-foreground tabular-nums">
          {sizeText(file.size)}
        </span>
      </button>
      {open && renderContent(file)}
    </li>
  );
}

/**
 * 一条技能的详情。
 * @param props.ownerName 归属的那个 Bot 的名称（Bot 自己的技能才有），写进「db-01 自己的」
 * @param props.renderContent 点开一个文件时，在那一行下面显示的内容
 */
function SkillDetailView({
  skill,
  ownerName,
  updatedByName,
  now,
  renderContent,
}: {
  skill: SkillDetail;
  ownerName?: string | undefined;
  updatedByName?: string | undefined;
  now: number;
  renderContent: (file: SkillFile) => ReactNode;
}) {
  const paths = usePaths();
  const fields = frontmatterFields(skill.frontmatter);
  return (
    <div className="flex flex-col gap-4">
      <Button asChild variant="ghost" size="sm" className="-ml-3 w-fit">
        <Link to={paths.board("skills")}>返回技能</Link>
      </Button>
      <header className="flex flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Icon name="skill" className="shrink-0" />
          <h2 className="min-w-0 font-mono text-headline-lg break-all">{skill.name}</h2>
          <Badge variant="outline">{ownerText(skill.owner, ownerName)}</Badge>
        </div>
        <p className="text-body-md">{skill.description}</p>
        <p className="text-label-sm text-muted-foreground">
          {filesText(skill)} · {updatedByName ? zh`${updatedByName}装于` : "装于"}{" "}
          {formatTime(skill.updatedAt, now)}
        </p>
      </header>
      {fields.length > 0 && (
        <Card>
          <CardTitle>字段</CardTitle>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {fields.map((field) => (
              <div key={field.key} className="contents">
                <dt className="font-mono text-mono-sm text-muted-foreground">{field.key}</dt>
                <dd className="min-w-0 text-body-sm break-words whitespace-pre-wrap">
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
      <Card>
        <CardTitle className="font-mono">SKILL.md</CardTitle>
        {skill.body.trim() ? (
          <Markdown text={skill.body} />
        ) : (
          <p className="text-body-sm text-muted-foreground">正文是空的。</p>
        )}
      </Card>
      <Card className="gap-1">
        <CardTitle className="mb-2">文件</CardTitle>
        <ul className="flex flex-col">
          {skill.files.map((file) => (
            <FileRow key={file.path} file={file} renderContent={renderContent} />
          ))}
        </ul>
      </Card>
    </div>
  );
}

function DetailTab({ id, now }: { id: string; now: number }) {
  const detail = useQuery(skillQueries.detail(id));
  const bots = useQuery(botQueries.list());
  if (!detail.data) {
    if (detail.error instanceof ApiFailure && detail.error.status === 404)
      return <NotFound what="技能" />;
    return detail.isError ? (
      <LoadError
        what="技能"
        error={errorText(detail.error)}
        onRetry={() => void detail.refetch()}
      />
    ) : (
      <Loading />
    );
  }
  const owner = detail.data.owner;
  return (
    <SkillDetailView
      skill={detail.data}
      ownerName={owner.kind === "bot" ? botName(bots.data, owner.botId) : undefined}
      updatedByName={botName(bots.data, detail.data.updatedBy)}
      now={now}
      renderContent={(file) => <FileContent skillId={id} file={file} />}
    />
  );
}

/** 「技能」标签的内容：地址里有 `skillId` 时是这条技能的详情，否则是列表。 */
export function BoardSkillsView() {
  const { skillId } = useParams();
  const skills = useQuery({ ...skillQueries.list(), enabled: !skillId });
  const bots = useQuery(botQueries.list());
  const now = useNow(false);
  if (skillId) return <DetailTab id={skillId} now={now} />;
  if (!skills.data)
    return skills.isError ? (
      <LoadError
        what="技能"
        error={errorText(skills.error)}
        onRetry={() => void skills.refetch()}
      />
    ) : (
      <Loading />
    );
  return <SkillListView skills={skills.data} bots={bots.data} now={now} />;
}
