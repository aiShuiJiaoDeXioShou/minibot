/**
 * 选 Bot 在哪台机器上干活的选择框（D1），新建 Bot 的弹窗和 Bot 设置共用：主机在最前面，其余按名称排，
 * 离线的后面写「（离线）」，最后一项是「先不安排」（值是 `NO_MACHINE`）。
 */
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { machineChoices, NO_MACHINE } from "@/lib/bot-machine.ts";
import type { Machine } from "@minibot/protocol/api";

/**
 * @param props.value 选中的机器 id，或 `NO_MACHINE`
 */
export function MachineSelect({
  id,
  machines,
  value,
  disabled,
  onChange,
}: {
  id: string;
  machines: readonly Machine[];
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {machineChoices(machines).map((m) => (
          <SelectItem key={m.id} value={m.id}>
            {m.name}
            {!m.online && "（离线）"}
          </SelectItem>
        ))}
        <SelectItem value={NO_MACHINE}>先不安排</SelectItem>
      </SelectContent>
    </Select>
  );
}
