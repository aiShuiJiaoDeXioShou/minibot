/** 选模型的下拉框，按 provider 分组。只列出 server 上已经接入的 provider 的模型（PRD M-3）。 */
import { Fragment } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import type { Provider } from "@/lib/model.ts";

// Radix Select 不允许空串作为选项的值，用它代表「用默认模型」。
const DEFAULT = "__default";

/**
 * @param props.value 选中的模型；`undefined` 表示用团队的默认模型
 * @param props.defaultModel 给了就在最前面加一项「默认（xxx）」，选它时 `onChange` 收到 `undefined`
 */
export function ModelSelect({
  id,
  providers,
  value,
  defaultModel,
  onChange,
}: {
  id?: string;
  providers: readonly Provider[];
  value: string | undefined;
  defaultModel?: string;
  onChange: (model: string | undefined) => void;
}) {
  return (
    <Select value={value ?? DEFAULT} onValueChange={(v) => onChange(v === DEFAULT ? undefined : v)}>
      <SelectTrigger id={id} className="font-mono">
        <SelectValue placeholder="选一个模型" />
      </SelectTrigger>
      <SelectContent>
        {defaultModel && <SelectItem value={DEFAULT}>默认（{defaultModel}）</SelectItem>}
        {providers
          .filter((p) => p.connected)
          .map((p) => (
            <Fragment key={p.id}>
              <SelectGroup>
                <SelectLabel>{p.name}</SelectLabel>
                {p.models.map((m) => (
                  <SelectItem key={m} value={m} className="font-mono">
                    {m}
                  </SelectItem>
                ))}
              </SelectGroup>
            </Fragment>
          ))}
      </SelectContent>
    </Select>
  );
}
