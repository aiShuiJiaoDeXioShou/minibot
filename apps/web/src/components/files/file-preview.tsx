/**
 * 文件的预览（DESIGN.md「预览弹窗」）：成果和附件（D2、D7）共用，只认 `FileRef`。
 * 点开占满整个窗口（盖住 Bot 聊天框），顶部保留文件名、大小、下载和关闭，内容区按类型显示：
 * 文字和 Markdown 从 server 取内容（`lib/files/queries.ts` 的 `fileQueries.text`，只在打开时取），图片直接用预览地址；
 * HTML 同样按纯文本取回，放进禁用脚本、不同源的沙箱 iframe 里渲染，不把文件内容当页面插进本站。
 * 这里不会收到 `pdf`（调用方直接用浏览器默认方式打开）和不能预览的文件（调用方直接下载）。
 */
import type { FileRef } from "@minibot/protocol/api";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "#components/graphics/icon.tsx";
import { Loading } from "#components/layout/layout.tsx";
import { Markdown } from "#components/markdown.tsx";
import { Button } from "#components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "#components/ui/dialog.tsx";
import { errorText } from "#lib/api.ts";
import { fileUrl, formatFileSize } from "#lib/files/files.ts";
import { fileQueries } from "#lib/files/queries.ts";

function TextContent({ file }: { file: FileRef }) {
  const text = useQuery(fileQueries.text(file.id));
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
  if (file.preview === "markdown")
    return (
      <div className="mx-auto w-full max-w-content px-4 py-6 md:px-6">
        <Markdown text={text.data} />
      </div>
    );
  if (file.preview === "html")
    return text.data ? (
      // 空 sandbox：禁用脚本，也不给同源权限，文件里的代码碰不到本站的页面和登录态。
      <iframe
        title={file.name}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={text.data}
        className="size-full border-0 bg-white"
      />
    ) : (
      <p className="px-4 py-6 text-body-sm text-muted-foreground md:px-6">（空文件）</p>
    );
  return (
    <div className="mx-auto w-full max-w-content px-4 py-6 md:px-6">
      <pre className="rounded-lg bg-muted px-3.5 py-2.5 font-mono text-mono-sm break-words whitespace-pre-wrap">
        {text.data || "（空文件）"}
      </pre>
    </div>
  );
}

/**
 * 预览。`file.preview` 为 `pdf` 或没有值时不该打开它（调用方直接打开或下载）。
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
  const html = file.preview === "html";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // 全屏预览不做 `index.css` 里的 surface-enter 淡入：从透明淡入会让底下的整页先闪一下。
        style={{ translate: "none", transform: "none", animation: "none" }}
        className="fixed inset-0 top-0 left-0 flex h-dvh w-full max-w-none grid-cols-none flex-col gap-0 rounded-none border-0 bg-background p-0 shadow-none"
      >
        <div className="flex min-h-14 shrink-0 items-center gap-3 border-b px-4 py-2 md:px-6">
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
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="关闭"
            onClick={() => onOpenChange(false)}
          >
            <Icon name="close" />
          </Button>
        </div>
        {open && (
          <div className={html ? "min-h-0 flex-1" : "min-h-0 flex-1 overflow-auto"}>
            {file.preview === "image" ? (
              <div className="flex h-full items-center justify-center p-4 md:p-6">
                <img
                  src={fileUrl(file.id, true)}
                  alt={file.name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            ) : (
              <TextContent file={file} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
