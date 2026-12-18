/**
 * 附件（D7）的界面零件：消息里的附件、输入框里待发送的附件（`attachment-chip`）、把文件拖进对话区时盖在上面的提示。
 * 状态怎么变在 `lib/attachments.ts`，输入框本身在 `composer.tsx`。
 */
import type { FileRef } from "@minibot/protocol/api";
import { Icon } from "@/components/icon.tsx";
import { fileSize, middleEllipsis, type PendingAttachment } from "@/lib/attachments.ts";
import { fileUrl } from "@/lib/files.ts";
import { cn } from "@/lib/utils.ts";

/**
 * 一条成员消息的附件，竖着排在文字气泡上面，和气泡同一侧（DESIGN.md「文件卡片」的「在成员的消息里」）。
 * @param props.files 按附上的顺序
 * @param props.self 是不是当前成员自己发的（靠右）
 */
export function MessageAttachments({ files, self }: { files: readonly FileRef[]; self: boolean }) {
  // shortcut: D7 和 D2 合并后换成 D2 的文件卡片（缩略图、点了预览），这里先只有文件名、大小和下载。
  return (
    <div className={cn("flex w-full flex-col gap-1.5", self ? "items-end" : "items-start")}>
      {files.map((file) => (
        <div
          key={file.id}
          className="flex h-14 w-full max-w-90 items-center gap-3 rounded-lg border bg-card pr-2 pl-3"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
            <Icon name="file" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-label-lg" title={file.name}>
              {middleEllipsis(file.name, 40)}
            </span>
            <span className="block text-label-sm text-muted-foreground">{fileSize(file.size)}</span>
          </span>
          <a
            href={fileUrl(file.id)}
            download={file.name}
            aria-label={`下载 ${file.name}`}
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Icon name="download" />
          </a>
        </div>
      ))}
    </div>
  );
}

/**
 * 输入框里一个待发送的附件：缩略图或 `file` 图标、文件名、大小或上传进度、移除按钮；没传上时文件名变红，可以重试。
 * @param props.onRetry 点了「重试」
 * @param props.onRemove 点了移除；上传中的由调用方中止上传
 */
export function AttachmentChip({
  item,
  onRetry,
  onRemove,
}: {
  item: PendingAttachment;
  onRetry: () => void;
  onRemove: () => void;
}) {
  return (
    <li
      className="flex h-10 max-w-full items-center gap-2 rounded-md bg-muted pr-1.5 pl-2"
      title={item.state === "failed" ? `${item.name}：${item.error}` : item.name}
    >
      {item.preview ? (
        <img src={item.preview} alt="" className="size-7 shrink-0 rounded-sm object-cover" />
      ) : (
        <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
          <Icon name="file" />
        </span>
      )}
      <span className="flex min-w-0 flex-col">
        <span
          className={cn(
            "max-w-40 truncate text-label-md",
            item.state === "failed" && "text-destructive",
          )}
        >
          {middleEllipsis(item.name, 22)}
        </span>
        <span className="text-label-sm text-muted-foreground">
          {item.state === "uploading" && `上传中 ${item.progress}%`}
          {item.state === "done" && fileSize(item.size)}
          {item.state === "failed" && (
            <>
              没传上 ·{" "}
              <button
                type="button"
                onClick={onRetry}
                className="cursor-pointer text-foreground underline-offset-2 hover:underline"
              >
                重试
              </button>
            </>
          )}
        </span>
      </span>
      <button
        type="button"
        aria-label={`移除 ${item.name}`}
        onClick={onRemove}
        className="ml-auto flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Icon name="close" />
      </button>
    </li>
  );
}

/** 文件拖进对话区时盖在上面的一层：内缩 8px 的一圈描边，正中是图标和一句说明。 */
export function DropOverlay() {
  return (
    // 底下先垫一层不透明的背景色：`accent` 本身是半透明的悬停色，直接盖上去会透出下面的消息。
    <div className="pointer-events-none absolute inset-0 z-20 bg-background p-2">
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-2xl border border-brand bg-accent px-6 text-center">
        <Icon name="attach" />
        <p className="text-label-lg">松开就附上。一条消息最多 10 个，单个不超过 20 MB。</p>
      </div>
    </div>
  );
}
