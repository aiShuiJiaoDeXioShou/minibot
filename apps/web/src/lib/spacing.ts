/**
 * 把名称拼进中文句子时的空格。名称是用户起的，可能是中文（「主机」），也可能是英文或数字开头、结尾（「db-01」）：
 * 中文和英文、数字之间留一个空格，中文和中文之间不留（DESIGN.md「Voice & Content Strategy」）。
 * 只处理名称和两边文字相接的地方，名称内部和句子里别的地方照原样。不依赖 React，界面和测试共用。
 */

const HAN = /\p{Script=Han}/u;
const LATIN = /[A-Za-z0-9]/;

// 左边的最后一个字和右边的第一个字，一个是汉字、一个是英文字母或数字时，中间要一个空格。
function needsSpace(left: string, right: string): boolean {
  const a = left.at(-1);
  const b = right[0];
  if (!a || !b) return false;
  return (HAN.test(a) && LATIN.test(b)) || (LATIN.test(a) && HAN.test(b));
}

/**
 * 拼一句带名称的中文：写的时候名称两边不加空格（zh`跟${name}说点什么`），这里按名称两端的字决定要不要补：
 * 「跟主机说点什么」「跟 file-server 说点什么」。插进去的值只在和相邻文字相接的那一端补空格，
 * 用「」括起来的名称挨着的是括号，不会补。
 */
export function zh(strings: TemplateStringsArray, ...values: (string | number)[]): string {
  let out = strings[0]!;
  values.forEach((value, i) => {
    const text = String(value);
    const next = strings[i + 1]!;
    out += (needsSpace(out, text) ? " " : "") + text;
    out += (needsSpace(text, next) ? " " : "") + next;
  });
  return out;
}
