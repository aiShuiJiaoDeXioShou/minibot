/**
 * 文件的预览弹窗（DESIGN.md「预览弹窗」）：成果和附件（D2、D7）共用，只认 `FileRef`。
 * 文字和 Markdown 从 server 取内容（`lib/queries/deliverables.ts` 的 `fileTextQuery`，只在弹窗打开时取），图片直接用预览地址。
 * Markdown 用站内自己的渲染（`components/markdown.tsx`），不把文件内容当 HTML 插进页面。
 */
import type { FileRef } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "@/components/icon.tsx";
import { Loading } from "@/components/layout.tsx";
import { Markdown } from "@/components/markdown.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { errorText } from "@/lib/api.ts";
import { fileUrl, formatFileSize } from "@/lib/files.ts";
import { fileTextQuery } from "@/lib/queries/deliverables.ts";

function TextContent({ file }: { file: FileRef }) {
  const text = useQuery(fileTextQuery(file.id));
  if (text.data === undefined)
    return text.isError ? (
      <div className="flex flex-col items-center gap-3 py-10 text-body-sm text-muted-foreground">
        <p role="alert">没有取到内容：{errorText(text.error)}</p>
        <Button variant="outline" size="sm" onClick={() => void text.refetch()}>
          重试
        </Button>
      </div>
    ) : (
      <Loading />
    );
  if (file.preview === "markdown") return <Markdown text={text.data} />;
  return (
    <pre className="rounded-lg bg-muted px-3.5 py-2.5 font-mono text-mono-sm break-words whitespace-pre-wrap">
      {text.data || "（空文件）"}
    </pre>
  );
}

/**
 * 预览弹窗。`file.preview` 没有值时不该打开它（调用方直接下载）。
 * @param props.open 是否打开；关闭时不取内容
 */
export function FilePreviewDialog({
  file,
  open,
  onOpenChange,
}: {
  file: FileRef;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-content flex-col gap-4 max-md:inset-0 max-md:size-full max-md:max-h-none max-md:max-w-none max-md:translate-0 max-md:rounded-none">
        <div className="flex min-w-0 items-center gap-3 pr-10">
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate">{file.name}</DialogTitle>
            <DialogDescription className="text-label-sm">
              {formatFileSize(file.size)}
            </DialogDescription>
          </div>
          <Button variant="outline" size="sm" asChild>
            <a href={fileUrl(file.id)} download={file.name}>
              <Icon name="download" />
              下载
            </a>
          </Button>
        </div>
        {open && (
          <div className="min-h-0 flex-1 overflow-auto">
            {file.preview === "image" ? (
              <img
                src={fileUrl(file.id, true)}
                alt={file.name}
                className="mx-auto max-h-[70vh] max-w-full object-contain"
              />
            ) : (
              <TextContent file={file} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
