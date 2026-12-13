/**
 * 本仓库自己的 oxlint 规则，检查 AGENTS.md「注释」一节里能自动检查的三条，以及图标只能写在一处。
 * 由根目录 .oxlintrc.json 的 jsPlugins 加载；oxlint 的 JS 插件接口和 ESLint 的相同。
 */
import type { RuleTester } from "oxlint/plugins-dev";

type Rule = Parameters<RuleTester["run"]>[1];

// 给工具看的指令（oxlint-disable、@ts-expect-error 等）不算注释正文。
const DIRECTIVE = /^\s*(oxlint|eslint|knip|@ts-)/;
// 判断有没有英文单词之前先去掉的部分：反引号里的代码、链接、JSDoc 标签和它后面的类型。
const NOT_PROSE = /`[^`]*`|https?:\/\/\S+|@\w+(\s*\{[^}]*\})?/g;

/** 注释只能用中文写：一条注释里有英文单词、却没有一个汉字时报错。 */
export const chineseComments: Rule = {
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const text = comment.value;
          if (comment.type === "Shebang" || DIRECTIVE.test(text)) continue;
          if (/\p{Script=Han}/u.test(text) || !/[A-Za-z]{2}/.test(text.replace(NOT_PROSE, "")))
            continue;
          context.report({
            loc: comment.loc,
            message: "注释只能用中文写（标识符、命令、专有名词可以保留原文）。",
          });
        }
      },
    };
  },
};

/** 每个源文件的第一条语句之前要有注释，说明这个模块负责什么。 */
export const moduleComment: Rule = {
  create(context) {
    return {
      Program(node) {
        const first = node.body[0];
        if (!first) return;
        const lead = context.sourceCode.getCommentsBefore(first);
        if (lead.some((comment) => comment.type !== "Shebang")) return;
        context.report({ node: first, message: "文件开头要有一段注释，说明这个模块负责什么。" });
      },
    };
  },
};

/** 带声明的导出（`export const`、`export function`、`export default` 等）前面要紧跟一段 JSDoc。 */
export const exportJsdoc: Rule = {
  create(context) {
    const message =
      "导出的声明前要有 JSDoc（/** … */），写调用方需要知道、代码又表达不出来的约定。";
    const hasJsdoc = (node: Parameters<typeof context.sourceCode.getCommentsBefore>[0]) => {
      const doc = context.sourceCode.getCommentsBefore(node).at(-1);
      return doc?.type === "Block" && doc.value.startsWith("*");
    };
    return {
      ExportNamedDeclaration(node) {
        // `export { a }` 和 `export * from` 是转出，文档写在声明的地方。
        if (node.declaration && !hasJsdoc(node)) context.report({ node, message });
      },
      ExportDefaultDeclaration(node) {
        if (!hasJsdoc(node)) context.report({ node, message });
      },
    };
  },
};

/** `<svg>` 只能写在图标组件里，别处用 `<Icon name="…" />`。图标组件所在的文件在 .oxlintrc.json 里关掉这条规则。 */
export const noRawSvg: Rule = {
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "svg")
          context.report({
            node,
            message:
              '不要在这里写 <svg>。用 <Icon name="…" />；没有合适的图标时按 .agents/skills/minibot-icons/SKILL.md 画一个。',
          });
      },
    };
  },
};

/** oxlint 插件对象。规则在 .oxlintrc.json 里写成 `minibot/<规则名>`。 */
export default {
  meta: { name: "minibot" },
  rules: {
    "chinese-comments": chineseComments,
    "module-comment": moduleComment,
    "export-jsdoc": exportJsdoc,
    "no-raw-svg": noRawSvg,
  },
};
