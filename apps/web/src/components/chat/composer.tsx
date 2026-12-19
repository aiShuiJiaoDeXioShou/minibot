/**
 * 对话底部的输入框（DESIGN.md「输入框」「输入框里的附件」两条）：胶囊形，回车发送、Shift + 回车换行，输入 `@` 弹出 Bot 列表；
 * 左边的按钮附上文件，也可以把文件拖进对话区、在输入框里粘贴图片（D7）。
 * 用输入法打中文时，选字的回车不算发送。@ 的识别和替换、草稿在 `composer.logic.ts`，附件的状态变化在 `lib/chats/attachments.ts`。
 * 发送成功后才清空文字和附件；失败时原因显示在输入框上面，写的内容和附件都留着，可以直接再发。
 *
 * - 附件选好就开始上传，每个一个 `AbortController`：移除还在传的附件时中止它。上传的结果回来时附件已经被移除了的，什么都不改。
 * - 拖放的范围是整个对话区：输入框往上找带 `data-drop-zone` 的元素（`ChatPane` 的最外层），在它上面监听拖放、盖上提示。
 *   这是和 React 之外的 DOM 同步，所以写在 `useEffect` 里。
 */
import {
  type ClipboardEvent,
  type KeyboardEvent,
  useEffect,
  useEffectEvent,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AttachmentChip, DropOverlay } from "./attachments.tsx";
import { BotAvatar } from "#components/graphics/bot-avatar.tsx";
import { Icon } from "#components/graphics/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { errorText } from "#lib/errors.ts";
import {
  admit,
  attachmentIds,
  canSend,
  messageProblem,
  type PendingAttachment,
  pasteName,
  reduceAttachments,
  type Uploader,
} from "#lib/chats/attachments.ts";
import { getDraft, setDraft, activeMention, applyMention } from "./composer.logic.ts";
import { cn } from "#lib/utils.ts";

let nextKey = 0;

/** `@` 列表里的一项：一个 Bot，`detail` 是它所在的机器。 */
export type MentionCandidate = { name: string; botId: string; detail: string; online: boolean };

/**
 * 输入框。
 * @param props.candidates 可以 @ 的对象；不给时输入 `@` 不弹列表（Bot 自己的对话里不用 @）
 * @param props.onSend 发送的文字（已去掉首尾空白）和附件的文件 id（按附上的顺序）；文字和附件至少有一样。
 *   返回 Promise 时等它的结果：`false` 表示没发出去，不清空
 * @param props.pending 正在发送，这时不能再发
 * @param props.error 上一次没发出去的原因
 * @param props.upload 上传一个附件：正式页面给 `uploadFile`，设计稿给假的
 * @param props.initial 一开始就有的待发送附件，设计稿用来展示各种状态
 * @param props.draftKey 把没发出去的文字按它记住（对话 id），卸载后再挂载时恢复
 */
export function Composer({
  placeholder,
  candidates = [],
  pending = false,
  error,
  onSend,
  upload,
  initial = [],
  draftKey,
}: {
  placeholder: string;
  candidates?: readonly MentionCandidate[];
  pending?: boolean;
  error?: string | undefined;
  onSend: (text: string, attachments: string[]) => Promise<boolean> | void;
  upload: Uploader;
  initial?: readonly PendingAttachment[];
  draftKey?: string;
}) {
  const [value, setValue] = useState(() => (draftKey ? getDraft(draftKey) : ""));
  const [attached, dispatch] = useReducer(reduceAttachments, [...initial]);
  // 超限时写在输入框下面的说明，下一次附文件或发送后消失。
  const [notices, setNotices] = useState<string[]>([]);
  const [dropZone, setDropZone] = useState<HTMLElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // 每个附件的原文件（重试时再传一次）和中止上传的开关。
  const sources = useRef(new Map<string, { file: File; abort: AbortController }>());
  // 卸载时要释放的本地预览地址。
  const previews = useRef(new Set<string>());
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

  const change = (next: string) => {
    setValue(next);
    if (draftKey) setDraft(draftKey, next);
  };

  const pick = (name: string) => {
    if (!mention) return;
    const next = applyMention(value, caret, mention, name);
    change(next.value);
    setCaret(next.caret);
    // 受控的 textarea 要等 React 写入新值后再移动光标。
    requestAnimationFrame(() => area.current?.setSelectionRange(next.caret, next.caret));
  };
  const start = (key: string, file: File) => {
    const abort = new AbortController();
    sources.current.set(key, { file, abort });
    upload(file, (progress) => dispatch({ type: "progress", key, progress }), abort.signal).then(
      (ref) => dispatch({ type: "done", key, file: ref }),
      (failure: unknown) => {
        if (abort.signal.aborted) return;
        dispatch({ type: "failed", key, error: errorText(failure) });
      },
    );
  };
  const attach = (files: readonly File[]) => {
    const { accepted, notices: problems } = admit(attached.length, files);
    setNotices(problems);
    const items = accepted.map((file) => {
      const key = `a${++nextKey}`;
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
      if (preview) previews.current.add(preview);
      return { key, name: file.name, size: file.size, ...(preview && { preview }), file };
    });
    if (items.length === 0) return;
    dispatch({ type: "add", items: items.map(({ file: _file, ...item }) => item) });
    for (const item of items) start(item.key, item.file);
    area.current?.focus();
  };
  const remove = (item: PendingAttachment) => {
    sources.current.get(item.key)?.abort.abort();
    sources.current.delete(item.key);
    if (item.preview) {
      URL.revokeObjectURL(item.preview);
      previews.current.delete(item.preview);
    }
    dispatch({ type: "remove", key: item.key });
  };
  const retry = (item: PendingAttachment) => {
    const source = sources.current.get(item.key);
    if (!source) return;
    dispatch({ type: "retry", key: item.key });
    start(item.key, source.file);
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const images = [...e.clipboardData.files].filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    e.preventDefault();
    const now = new Date();
    attach(images.map((file) => new File([file], pasteName(now, file.type), { type: file.type })));
  };

  const text = value.trim();
  const ready = canSend(text, attached);
  // 写了字才说明哪里不行（如超过 20000 个字符）；什么都没写时不报「请填写消息」，只是不能发送。
  const problem = text ? messageProblem(text, attached) : undefined;
  const send = async () => {
    if (!ready || pending) return;
    const sent = attached;
    if ((await onSend(text, attachmentIds(sent))) === false) return;
    // 发送期间又改了内容的，留着改过的。
    setValue((typed) => {
      const next = typed.trim() === text ? "" : typed;
      if (draftKey) setDraft(draftKey, next);
      return next;
    });
    setCaret(0);
    setNotices([]);
    for (const item of sent) {
      sources.current.delete(item.key);
      if (item.preview) {
        URL.revokeObjectURL(item.preview);
        previews.current.delete(item.preview);
      }
      dispatch({ type: "remove", key: item.key });
    }
  };

  // 找到对话区，监听拖放。`dragenter` 和 `dragleave` 在子元素之间移动时也会成对触发，用计数判断是不是真的离开了。
  // `attach` 每次渲染都是新的函数，包成 effect event，免得每次渲染都重新挂监听。
  const onDropFiles = useEffectEvent((files: File[]) => attach(files));
  useEffect(() => {
    const zone = area.current?.closest<HTMLElement>("[data-drop-zone]") ?? null;
    setDropZone(zone);
    if (!zone) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      onDropFiles([...(e.dataTransfer?.files ?? [])]);
    };
    zone.addEventListener("dragenter", enter);
    zone.addEventListener("dragover", over);
    zone.addEventListener("dragleave", leave);
    zone.addEventListener("drop", drop);
    return () => {
      zone.removeEventListener("dragenter", enter);
      zone.removeEventListener("dragover", over);
      zone.removeEventListener("dragleave", leave);
      zone.removeEventListener("drop", drop);
    };
  }, [area]);
  // 离开对话时中止还在传的附件，释放图片的本地预览。
  useEffect(() => {
    const running = sources.current;
    const urls = previews.current;
    return () => {
      for (const { abort } of running.values()) abort.abort();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [sources, previews]);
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
      <div className="flex flex-col gap-1.5 rounded-3xl border bg-card px-2 py-1.75 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
        {attached.length > 0 && (
          <ul aria-label="待发送的附件" className="flex flex-wrap gap-1.5 px-1 pt-0.5">
            {attached.map((item) => (
              <AttachmentChip
                key={item.key}
                item={item}
                onRetry={() => retry(item)}
                onRemove={() => remove(item)}
              />
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label="附上文件"
            onClick={() => picker.current?.click()}
          >
            <Icon name="attach" />
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              attach([...(e.target.files ?? [])]);
              // 清掉选择，同一个文件移除后还能再选。
              e.target.value = "";
            }}
          />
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
              change(e.target.value);
              setCaret(e.target.selectionStart);
              setHighlight(0);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            className="field-sizing-content max-h-48 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1 py-1.5 text-body-lg outline-none placeholder:text-faint-foreground"
          />
          <Button
            size="icon"
            aria-label="发送"
            disabled={!ready || pending}
            onClick={() => void send()}
          >
            <Icon name="send" />
          </Button>
        </div>
      </div>
      {problem && (
        <p role="alert" className="px-5 pt-1.5 text-label-sm text-destructive">
          {problem}
        </p>
      )}
      {notices.length > 0 && (
        <p role="alert" className="px-5 pt-1.5 text-label-sm text-destructive">
          {notices.join(" ")}
        </p>
      )}
      {dragging && dropZone && createPortal(<DropOverlay />, dropZone)}
    </div>
  );
}
