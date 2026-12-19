/**
 * 输入框里待发送的附件（D7）：附上时按上限挑出能附上的、写出超限的说明，上传过程中的状态变化，什么时候能发送。
 * 全是纯函数，不依赖 React；界面在 `components/chat/composer.tsx`。上传的函数由页面交给输入框，正式的是 `lib/files/queries.ts` 的 `uploadFile`。
 * 上限（单个 20 MB、一条消息 10 个）取自 `@minibot/protocol`，和 server 的校验一致；这里先挡一次，免得传了 20 MB 才被拒。
 * 能不能发送用发消息的请求体 schema 判断，也和 server 一致。
 */
import { ATTACHMENTS_MAX, FILE_MAX_BYTES } from "@minibot/protocol";
import { type FileRef, sendMessageBodySchema } from "@minibot/protocol/api";
import { schemaProblem } from "#lib/form.ts";

/**
 * 上传一个文件的函数：`onProgress` 收到 0～100 的进度；`signal` 中止时放弃上传，Promise 以 `AbortError` 拒绝。
 * 其他失败时以带原因的错误拒绝，原因显示在附件上。正式页面用 `lib/files/queries.ts` 的 `uploadFile`，设计稿换成假的。
 */
export type Uploader = (
  file: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
) => Promise<FileRef>;

/**
 * 一个待发送的附件。`key` 是浏览器这边给的，上传完成前没有文件 id；`progress` 是 0～100。
 * `uploading` 上传中；`done` 传完了，`file` 是 server 给的；`failed` 没传上，`error` 是原因，可以重试。
 * `preview` 是图片的本地预览地址（`URL.createObjectURL`），由界面负责释放。
 */
export type PendingAttachment = {
  key: string;
  name: string;
  size: number;
  preview?: string;
} & (
  | { state: "uploading"; progress: number }
  | { state: "done"; file: FileRef }
  | { state: "failed"; error: string }
);

/** 待发送附件的变化，`reduceAttachments` 按它改列表。 */
export type AttachmentAction =
  | { type: "add"; items: { key: string; name: string; size: number; preview?: string }[] }
  | { type: "progress"; key: string; progress: number }
  | { type: "done"; key: string; file: FileRef }
  | { type: "failed"; key: string; error: string }
  | { type: "retry"; key: string }
  | { type: "remove"; key: string }
  | { type: "clear" };

/**
 * 待发送附件的列表怎么变。不认识的 `key`（比如已经移除了的附件，上传结果才回来）什么都不改。
 * 进度只往前走，传完或失败之后再来的进度不算。
 */
export function reduceAttachments(
  list: readonly PendingAttachment[],
  action: AttachmentAction,
): PendingAttachment[] {
  const update = (key: string, change: (item: PendingAttachment) => PendingAttachment) =>
    list.map((item) => (item.key === key ? change(item) : item));
  const base = ({ key, name, size, preview }: PendingAttachment) => ({
    key,
    name,
    size,
    ...(preview && { preview }),
  });
  switch (action.type) {
    case "add":
      return [
        ...list,
        ...action.items.map((item) => ({ ...item, state: "uploading" as const, progress: 0 })),
      ];
    case "progress":
      return update(action.key, (item) =>
        item.state === "uploading" && action.progress > item.progress
          ? { ...item, progress: Math.min(100, Math.round(action.progress)) }
          : item,
      );
    case "done":
      return update(action.key, (item) => ({ ...base(item), state: "done", file: action.file }));
    case "failed":
      return update(action.key, (item) => ({
        ...base(item),
        state: "failed",
        error: action.error,
      }));
    case "retry":
      return update(action.key, (item) =>
        item.state === "failed" ? { ...base(item), state: "uploading", progress: 0 } : item,
      );
    case "remove":
      return list.filter((item) => item.key !== action.key);
    case "clear":
      return [];
  }
}

/** 字节数写成给人看的大小：「512 B」「48 KB」「1.2 MB」「1.2 GB」。 */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/**
 * 一次附上的几个文件里，哪些能附上（DESIGN.md「输入框里的附件」的「超限」）：单个超过 20 MB 的不附上；
 * 加上已有的超过 10 个时，多出来的不附上。
 * @param count 输入框里已经有几个待发送的附件
 * @returns `accepted` 是能附上的那些（保持原来的顺序）；`notices` 是要写在输入框下面的说明，每种情况一句
 */
export function admit<T extends { name: string; size: number }>(
  count: number,
  files: readonly T[],
): { accepted: T[]; notices: string[] } {
  const notices: string[] = [];
  const small = files.filter((file) => {
    if (file.size <= FILE_MAX_BYTES) return true;
    notices.push(`「${file.name}」有 ${fileSize(file.size)}，超过 20 MB，没有附上。`);
    return false;
  });
  const room = Math.max(0, ATTACHMENTS_MAX - count);
  if (small.length > room)
    notices.push(
      `一条消息最多 ${ATTACHMENTS_MAX} 个附件，多出来的 ${small.length - room} 个没有附上。`,
    );
  return { accepted: small.slice(0, room), notices };
}

/**
 * 文字和传完了的附件哪里不合 `sendMessageBodySchema`，和 server 是同一份规则：文字和附件至少有一样，文字最多 20000 个字符。
 * @param text 输入框里的文字
 * @returns 合格时是 `undefined`，否则是 server 收到同样的内容时会报的那句原因
 */
export function messageProblem(
  text: string,
  list: readonly PendingAttachment[],
): string | undefined {
  return schemaProblem(sendMessageBodySchema, { text, attachments: attachmentIds(list) });
}

/**
 * 能不能发送：附件都传完了（还在传或没传上的都不行），并且没有 `messageProblem` 说的问题。
 * @param text 输入框里的文字
 */
export function canSend(text: string, list: readonly PendingAttachment[]): boolean {
  if (list.some((item) => item.state !== "done")) return false;
  return messageProblem(text, list) === undefined;
}

/** 发送时带上的文件 id，按附上的顺序。调用方先用 `canSend` 确认都传完了。 */
export function attachmentIds(list: readonly PendingAttachment[]): string[] {
  return list.flatMap((item) => (item.state === "done" ? [item.file.id] : []));
}

/** 粘贴进来的图片的文件名：`paste-时分.扩展名`，如 `paste-1002.png`。 */
export function pasteName(at: Date, mime: string): string {
  const ext =
    mime
      .split("/")[1]
      ?.replace("jpeg", "jpg")
      .replace(/[^a-z0-9]/g, "") || "png";
  const hhmm = `${at.getHours()}`.padStart(2, "0") + `${at.getMinutes()}`.padStart(2, "0");
  return `paste-${hhmm}.${ext}`;
}

/**
 * 超长的文件名在中间省略、保留扩展名，如「very-long-n…ame.tar.gz」。按字符数算，中文算一个。
 * @param max 最多几个字符（含省略号）
 */
export function middleEllipsis(name: string, max: number): string {
  const chars = [...name];
  if (chars.length <= max) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot) : [];
  const keepExt = ext.length <= Math.floor(max / 2) ? ext : [];
  const room = max - 1 - keepExt.length;
  const stem = chars.slice(0, chars.length - keepExt.length);
  const head = Math.ceil(room * 0.6);
  const tail = room - head;
  return [...stem.slice(0, head), "…", ...stem.slice(stem.length - tail), ...keepExt].join("");
}
