/**
 * 选模型的下拉框，按 provider 分组。只列出 server 上已经接入的 provider 的模型（PRD M-3）。
 * 当前的值不在其中时（它的 provider 退出了，PRD M-5 规定 Bot 的模型不跟着改），照样显示它，标明现在用不了。
 */
import { Fragment } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select.tsx";
import { modelAvailable } from "#lib/settings/providers.ts";
import type { Provider } from "@minibot/protocol/api";

// Radix Select 不允许空串作为选项的值，用它代表「用默认模型」。
const DEFAULT = "__default";

/**
 * @param props.value 选中的模型；`undefined` 表示用团队的默认模型
 * @param props.withDefault 在最前面加一项「默认（xxx）」，选它时 `onChange` 收到 `undefined`。给 Bot 选模型时用
 * @param props.defaultModel 团队的默认模型，写在「默认」那一项的括号里；还没选时是 `undefined`
 */
export function ModelSelect({
  id,
  providers,
  value,
  withDefault = false,
  defaultModel,
  disabled,
  onChange,
}: {
  id?: string;
  providers: readonly Provider[];
  value: string | undefined;
  withDefault?: boolean;
  defaultModel?: string | undefined;
  disabled?: boolean;
  onChange: (model: string | undefined) => void;
}) {
  const unavailable = value !== undefined && !modelAvailable(providers, value);
  return (
    <Select
      // 没有值又没有「默认」那一项时给空串，Radix 才会显示占位文字。
      value={value ?? (withDefault ? DEFAULT : "")}
      disabled={disabled}
      onValueChange={(v) => onChange(v === DEFAULT ? undefined : v)}
    >
      <SelectTrigger id={id} className="font-mono">
        <SelectValue placeholder="选一个模型" />
      </SelectTrigger>
      <SelectContent>
        {withDefault && (
          <SelectItem value={DEFAULT}>
            默认（{defaultModel ?? "还没有选，在「设置」里选"}）
          </SelectItem>
        )}
        {unavailable && (
          <SelectItem value={value} className="font-mono">
            {value}（没有接入，现在用不了）
          </SelectItem>
        )}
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
