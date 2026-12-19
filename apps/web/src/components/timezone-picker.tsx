/**
 * 选时区：样子和下拉选择一样，点开后上面是筛选框、下面是列表（IANA 时区有 400 多个，Radix Select 不能输入筛选）。
 * 常用的几个排在最前面，排法和筛选在 `lib/text/timezones.ts`。键盘：输入筛选，上下键移动，回车选中，Esc 关闭。
 */
import { type KeyboardEvent, useId, useState } from "react";
import { Icon } from "#components/graphics/icon.tsx";
import { Input } from "#components/ui/input.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "#components/ui/popover.tsx";
import { filterTimezones } from "#lib/text/timezones.ts";
import { cn } from "#lib/utils.ts";

// 列表里一组的名称（「常用」「全部」），不能选。
function GroupLabel({ children }: { children: string }) {
  return (
    <li role="presentation" className="px-2.5 pt-2 pb-1 text-label-sm text-muted-foreground">
      {children}
    </li>
  );
}

/**
 * @param props.id 触发按钮的 id，给 `Label` 的 `htmlFor` 用
 * @param props.timezones 全部可选的时区，要包含 `value`
 * @param props.common 排在最前面的常用时区
 * @param props.onChange 选了一个和现在不同的时区
 */
export function TimezonePicker({
  id,
  value,
  timezones,
  common,
  disabled,
  className,
  onChange,
}: {
  id?: string;
  value: string;
  timezones: readonly string[];
  common: readonly string[];
  disabled?: boolean;
  className?: string;
  onChange: (timezone: string) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const shown = filterTimezones(timezones, common, query);
  const options = [...shown.common, ...shown.rest];
  const optionId = (index: number) => `${listId}-${index}`;

  const close = () => {
    setOpen(false);
    setQuery("");
    setActive(0);
  };
  const choose = (tz: string) => {
    close();
    if (tz !== value) onChange(tz);
  };
  const move = (index: number) => {
    setActive(index);
    document.getElementById(optionId(index))?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" && options.length > 0) {
      e.preventDefault();
      move(Math.min(active + 1, options.length - 1));
    } else if (e.key === "ArrowUp" && options.length > 0) {
      e.preventDefault();
      move(Math.max(active - 1, 0));
    } else if (e.key === "Enter" && options[active]) {
      e.preventDefault();
      choose(options[active]);
    }
  };
  const item = (tz: string, index: number) => (
    <li
      key={tz}
      id={optionId(index)}
      role="option"
      aria-selected={tz === value}
      data-active={index === active}
      onMouseMove={() => setActive(index)}
      onClick={() => choose(tz)}
      className="relative flex h-9 shrink-0 cursor-pointer items-center rounded-sm pr-8 pl-2.5 text-body-sm select-none data-[active=true]:bg-accent"
    >
      {tz}
      {tz === value && <Icon name="check" className="absolute right-2.5" />}
    </li>
  );
  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          className={cn(
            "flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-3 text-body-sm whitespace-nowrap focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:text-faint-foreground",
            className,
          )}
        >
          <span className="truncate">{value}</span>
          <Icon name="chevron-down" className="text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="flex flex-col gap-1">
        <Input
          role="combobox"
          aria-label="按名称找时区"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={options[active] ? optionId(active) : undefined}
          placeholder="按名称找，如 shanghai、new york"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        {options.length > 0 ? (
          <ul id={listId} role="listbox" className="flex max-h-72 flex-col overflow-y-auto">
            {shown.common.length > 0 && <GroupLabel>常用</GroupLabel>}
            {shown.common.map((tz, i) => item(tz, i))}
            {shown.common.length > 0 && shown.rest.length > 0 && <GroupLabel>全部</GroupLabel>}
            {shown.rest.map((tz, i) => item(tz, shown.common.length + i))}
          </ul>
        ) : (
          <p className="px-2.5 py-2 text-body-sm text-muted-foreground">
            没有名称里带「{query.trim()}」的时区。
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
