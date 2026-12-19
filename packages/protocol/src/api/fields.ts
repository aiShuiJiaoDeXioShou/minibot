/**
 * 网页请求的 schema 共用的写法：请求体的文字字段、模型的写法、查询参数里分页的 `limit`。只在本包里用，包入口不导出。
 *
 * 报错是给人看的中文原文，和 server 原来逐个取字段校验时的一字不差（测试、`docs/deploy.md` 和 README 里引用的是这些原文）。
 * 一个字段不合格时 zod 会给出几条原因，server 只报第一条（`core/http/body.ts`），所以检查按原来的先后排。
 */
import { z } from "zod";

/**
 * 请求体里一个必填的文字字段：不是字符串、去掉首尾空白后是空的时报「请填写<label>」，比 `min` 短时报「<label>至少 <min> 个字符」，
 * 比 `max` 长时报「<label>不能超过 <max> 个字符」。
 * 长度按 UTF-16 码元数算（`text.length`），和原来一样；zod 自带的 `.max()` 按 Unicode 码点数，所以不用它。
 * @param label 报错里用的中文名，如「名称」
 * @param limits `max` 是最多几个字符；`min` 是最少几个，默认 1，写 0 表示可以是空字符串（但字段本身还是要有）；
 *   `trim` 为 `false` 时不去掉首尾空白（密码、Markdown 全文）
 * @returns 解析出的值去掉了首尾空白（`trim: false` 时原样）
 */
export function textField(label: string, limits: { max: number; min?: number; trim?: boolean }) {
  const min = limits.min ?? 1;
  const text = z.string({ error: `请填写${label}` });
  return (limits.trim === false ? text : text.trim())
    .refine((value) => value.length > 0 || min === 0, `请填写${label}`)
    .refine((value) => value.length === 0 || value.length >= min, `${label}至少 ${min} 个字符`)
    .refine((value) => value.length <= limits.max, `${label}不能超过 ${limits.max} 个字符`);
}

const MODEL_ERROR = "模型要写成 provider/id 的形式";
const MODEL_MAX = 200;

/**
 * 模型的写法：`provider/id`，最多 200 个字符。不是字符串、没有 `/` 时报「模型要写成 provider/id 的形式」，
 * 超过 200 个字符时报「模型不能超过 200 个字符」；又长又没有 `/` 时报超长（长度先查）。
 * Bot 的模型和团队的默认模型都用它。server 上有没有这个模型、它的 provider 接入了没有，要看 server 的模型目录，不在这里判断。
 */
export const modelRef = z
  .string({ error: MODEL_ERROR })
  .refine((ref) => ref.length <= MODEL_MAX, `模型不能超过 ${MODEL_MAX} 个字符`)
  .refine((ref) => ref.includes("/"), MODEL_ERROR);

/**
 * 查询参数里的 `limit`：最多三位的十进制数字，值在 1 到 `max` 之间，解析成数字。不合格时报「limit 要是 1 到 <max> 之间的整数」。
 * 查询参数收到时都是字符串，所以输入是字符串；推出的类型是数字，网页按数字填，拼进地址时转成字符串。
 */
export function limitParam(max: number) {
  const error = `limit 要是 1 到 ${max} 之间的整数`;
  return z
    .string({ error })
    .refine((raw) => /^\d{1,3}$/.test(raw) && Number(raw) >= 1 && Number(raw) <= max, error)
    .transform(Number);
}
