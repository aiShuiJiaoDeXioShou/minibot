/**
 * 把 Bot 回复、台账、团队记忆里的 Markdown 拆成块和行内片段，由 `components/markdown.tsx` 显示。
 * shortcut: 只认标题、段落、列表、代码块、表格、加粗、行内代码和 @提及；Bot 开始输出链接、引用、嵌套列表时换成 react-markdown。
 */

/** 一个块。对话里每个块显示成一个气泡。 */
export type Block =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "code"; text: string }
  | { kind: "table"; head: string[]; rows: string[][] };

/** 一个行内片段。`mention` 不含 `@`。 */
export type Inline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "code"; text: string }
  | { kind: "mention"; name: string };

const LIST_ITEM = /^\s*(?:[-*]|(\d+)\.)\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}/;
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

/** 按行拆成块。空行分隔段落；代码块里的内容原样保留，不再解析。 */
export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
    } else if (line.startsWith("```")) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith("```"); i++) body.push(lines[i]!);
      i++; // 跳过结尾的 ```；没有结尾时一直读到最后（流式输出写到一半时就是这样）
      blocks.push({ kind: "code", text: body.join("\n") });
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push({ kind: "heading", text: line.replace(/^#+\s*/, "") });
      i++;
    } else if (line.trimStart().startsWith("|") && TABLE_RULE.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i]!.trimStart().startsWith("|"); i++)
        rows.push(cells(lines[i]!));
      blocks.push({ kind: "table", head, rows });
    } else if (LIST_ITEM.test(line)) {
      const ordered = Boolean(LIST_ITEM.exec(line)![1]);
      const items: string[] = [];
      // 从「- 」换成「1. 」时开始新的列表。
      for (
        let m;
        i < lines.length && (m = LIST_ITEM.exec(lines[i]!)) && Boolean(m[1]) === ordered;
        i++
      )
        items.push(m[2]!);
      blocks.push({ kind: "list", ordered, items });
    } else {
      const body: string[] = [];
      for (
        ;
        i < lines.length &&
        lines[i]!.trim() &&
        !LIST_ITEM.test(lines[i]!) &&
        !lines[i]!.startsWith("```");
        i++
      )
        body.push(lines[i]!);
      blocks.push({ kind: "paragraph", text: body.join("\n") });
    }
  }
  return blocks;
}

// @ 前面是字母或数字时不算提及，避免把邮箱地址当成提及。
// 加粗里可以有单个的 `*`（例如 cron 表达式 `* * * * *`）；`**` 紧挨着空白的不算开头或结尾。
const INLINE =
  /`([^`]+)`|\*\*(?!\s)(.+?)(?<!\s)\*\*|(?<![\w.%+-])@([^\s@，。、,:：；;!?！？()（）「」"'`]+)/g;

/** 拆出一行里的加粗、行内代码和 @提及，其余是普通文字。 */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: "code", text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: "bold", text: m[2] });
    else out.push({ kind: "mention", name: m[3]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
