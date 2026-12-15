/**
 * 对话底部的输入框（DESIGN.md「输入框」一条）：胶囊形，回车发送、Shift + 回车换行，输入 `@` 弹出 Bot 列表。
 * 用输入法打中文时，选字的回车不算发送。@ 的识别和替换在 `lib/mention.ts`。
 * 发送成功后才清空；失败时原因显示在输入框上面，写的内容留着，可以直接再发。
 */
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { BotAvatar } from "@/components/bot-avatar.tsx";
import { Icon } from "@/components/icon.tsx";
import { Button } from "@/components/ui/button.tsx";
import { activeMention, applyMention } from "@/lib/mention.ts";
import { cn } from "@/lib/utils.ts";

/** `@` 列表里的一项：一个 Bot，`detail` 是它所在的机器。 */
export type MentionCandidate = { name: string; botId: string; detail: string; online: boolean };

/**
 * 输入框。
 * @param props.candidates 可以 @ 的对象；不给时输入 `@` 不弹列表（Bot 自己的对话里不用 @）
 * @param props.onSend 发送的文字，已去掉首尾空白，不会是空串。返回 Promise 时等它的结果：`false` 表示没发出去，不清空
 * @param props.pending 正在发送，这时不能再发
 * @param props.error 上一次没发出去的原因
 */
export function Composer({
  placeholder,
  candidates = [],
  pending = false,
  error,
  onSend,
}: {
  placeholder: string;
  candidates?: readonly MentionCandidate[];
  pending?: boolean;
  error?: string;
  onSend: (text: string) => Promise<boolean> | void;
}) {
  const [value, setValue] = useState("");
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  // 按 Esc 关掉的是哪一个 @（它的位置），同一个 @ 不再自动弹出。
  const [dismissedAt, setDismissedAt] = useState(-1);
  const area = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  const mention = candidates.length ? activeMention(value, caret) : undefined;
  const matches = mention
    ? candidates
        .filter((c) => c.name.toLowerCase().includes(mention.query.toLowerCase()))
        .slice(0, 8)
    : [];
  const open = Boolean(mention && matches.length && dismissedAt !== mention.start);
  const current = Math.min(highlight, matches.length - 1);

  const pick = (name: string) => {
    if (!mention) return;
    const next = applyMention(value, caret, mention, name);
    setValue(next.value);
    setCaret(next.caret);
    // 受控的 textarea 要等 React 写入新值后再移动光标。
    requestAnimationFrame(() => area.current?.setSelectionRange(next.caret, next.caret));
  };
  const send = async () => {
    const text = value.trim();
    if (!text || pending) return;
    if ((await onSend(text)) === false) return;
    // 发送期间又改了内容的，留着改过的。
    setValue((typed) => (typed.trim() === text ? "" : typed));
    setCaret(0);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setHighlight((current + step + matches.length) % matches.length);
    } else if (open && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      pick(matches[current]!.name);
    } else if (open && e.key === "Escape") {
      setDismissedAt(mention!.start);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="relative">
      {error && !open && (
        <p role="alert" className="px-5 pb-2 text-label-sm text-destructive">
          没发出去：{error}
        </p>
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="可以 @ 的 Bot"
          className="absolute bottom-full left-0 mb-2 w-72 rounded-lg border bg-popover p-1 shadow-popover"
        >
          {matches.map((c, i) => (
            <li
              key={c.name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              // 用 mousedown 而不是 click：click 之前输入框会先失去焦点。
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c.name);
              }}
              onMouseEnter={() => setHighlight(i)}
              className={cn(
                "flex h-11 cursor-pointer items-center gap-2.5 rounded-sm px-2",
                i === current && "bg-accent",
              )}
            >
              <BotAvatar id={c.botId} size={24} mood={c.online ? "idle" : "offline"} />
              <span className="min-w-0 flex-1 truncate text-label-lg">{c.name}</span>
              <span className="text-label-sm text-muted-foreground">
                {c.online ? c.detail : `${c.detail} · 离线`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-3 rounded-3xl border bg-card py-2 pr-2 pl-5 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
        <textarea
          ref={area}
          rows={1}
          value={value}
          placeholder={placeholder}
          aria-label={placeholder}
          role={candidates.length ? "combobox" : undefined}
          aria-autocomplete={candidates.length ? "list" : undefined}
          aria-expanded={candidates.length ? open : undefined}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? `${listId}-${current}` : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setCaret(e.target.selectionStart);
            setHighlight(0);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          className="field-sizing-content max-h-48 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-body-lg outline-none placeholder:text-faint-foreground"
        />
        <Button
          size="icon"
          aria-label="发送"
          disabled={!value.trim() || pending}
          onClick={() => void send()}
        >
          <Icon name="send" />
        </Button>
      </div>
    </div>
  );
}
