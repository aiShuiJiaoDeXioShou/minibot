/**
 * 消息里的附件（D7）：和成果同一种卡片（文件名、大小、下载、可预览的直接预览），跟在这条消息的文字后面。
 */
import type { FileRef } from "@minibot/protocol/api";
import { Bubble } from "@/components/chat/parts.tsx";

/**
 * 一条消息的附件。
 * @param props.files 按附上的顺序
 * @param props.self 是不是当前成员自己发的（靠右）
 */
export function MessageAttachments({ files, self }: { files: readonly FileRef[]; self: boolean }) {
  // shortcut: D7 换成和成果一样的卡片，图标等新图标合进来后用 `attach`、`download`。
  return (
    <Bubble self={self} muted={!self}>
      {files.map((file) => file.name).join("、")}
    </Bubble>
  );
}
