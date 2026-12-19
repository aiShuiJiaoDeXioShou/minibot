/**
 * 把一条 shell 命令切成带类别的片段，给工作记录里展开的命令上色（DESIGN.md「工作记录」）。
 * 不是完整的 shell 解析器：只认引号、注释、`|` `;` `&&` `||` `&` 这些分隔符和重定向，够区分「命令名 / 参数 / 字符串」就行。
 * 切出来的片段按顺序拼起来和原文逐字相同，空白也在里面（类别是 `plain`）。
 */

/** 片段的类别：命令名、选项、普通参数、引号里的字符串、变量、分隔符和重定向、注释、空白和其余。 */
export type ShellTokenKind =
  | "command"
  | "flag"
  | "arg"
  | "string"
  | "variable"
  | "operator"
  | "comment"
  | "plain";

/** 一个片段。 */
export type ShellToken = { kind: ShellTokenKind; text: string };

// 分隔符之后的第一个词是命令名；重定向（`>`、`2>`、`<` 等）之后的词是文件，按参数算。
const SEPARATORS = new Set(["|", "||", "&&", ";", "&", "(", ")"]);
// 出现在命令名位置、但后面还跟着真正命令名的词。
const PREFIXES = new Set([
  "sudo",
  "env",
  "time",
  "nohup",
  "exec",
  "command",
  "xargs",
  "then",
  "do",
  "else",
  "if",
  "while",
  "until",
  "!",
]);

/**
 * 切分一条命令。
 * @returns 片段列表，按顺序拼起来等于 `source`
 */
export function highlightShell(source: string): ShellToken[] {
  const out: ShellToken[] = [];
  let i = 0;
  let expectCommand = true;
  const push = (kind: ShellTokenKind, text: string) => {
    const last = out.at(-1);
    if (last && last.kind === kind && (kind === "plain" || kind === "string")) last.text += text;
    else out.push({ kind, text });
  };

  while (i < source.length) {
    const ch = source[i]!;
    if (/\s/.test(ch)) {
      let j = i;
      while (j < source.length && /\s/.test(source[j]!)) j++;
      const space = source.slice(i, j);
      push("plain", space);
      // 换行和分号一样，结束一条命令。行尾 `\` 的续行不会走到这里：`\` 连同换行算在前一个词里。
      if (space.includes("\n")) expectCommand = true;
      i = j;
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(source[i - 1]!))) {
      const end = source.indexOf("\n", i);
      const j = end === -1 ? source.length : end;
      push("comment", source.slice(i, j));
      i = j;
      continue;
    }
    const op = /^(\|\||&&|\d?>>|\d?>&\d?|&>|\d?>|<<<|<<|<|\||;|&|\(|\))/.exec(source.slice(i));
    if (op) {
      push("operator", op[0]);
      i += op[0].length;
      if (SEPARATORS.has(op[0])) expectCommand = true;
      continue;
    }

    // 一个词：直到空白或分隔符，中间的引号、变量单独标出来。
    const start = out.length;
    let plainWord = "";
    const flushWord = () => {
      if (plainWord) out.push({ kind: "arg", text: plainWord });
      plainWord = "";
    };
    while (i < source.length) {
      const c = source[i]!;
      if (/\s/.test(c) || /^(\|\||&&|\||;|&|\(|\)|<|>)/.test(source.slice(i))) break;
      if (c === "'" || c === '"') {
        flushWord();
        let j = i + 1;
        while (j < source.length && source[j] !== c) j += source[j] === "\\" && c === '"' ? 2 : 1;
        j = Math.min(j + 1, source.length);
        push("string", source.slice(i, j));
        i = j;
        continue;
      }
      if (c === "$") {
        flushWord();
        const m = /^\$(\{[^}]*\}?|\([^)]*\)?|[A-Za-z_][A-Za-z0-9_]*|[0-9?#@*$!-])?/.exec(
          source.slice(i),
        )!;
        out.push({ kind: "variable", text: m[0] });
        i += m[0].length;
        continue;
      }
      if (c === "\\" && i + 1 < source.length) {
        plainWord += source.slice(i, i + 2);
        i += 2;
        continue;
      }
      plainWord += c;
      i++;
    }
    flushWord();

    const word = out
      .slice(start)
      .map((t) => t.text)
      .join("");
    const first = out[start];
    if (expectCommand && first?.kind === "arg") {
      // `FOO=1 cmd`：环境变量赋值不是命令名，下一个词才是。
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) continue;
      first.kind = "command";
      if (!PREFIXES.has(word)) expectCommand = false;
    } else if (first?.kind === "arg" && word.startsWith("-")) {
      first.kind = "flag";
    } else if (expectCommand) {
      expectCommand = false;
    }
  }
  return out;
}
