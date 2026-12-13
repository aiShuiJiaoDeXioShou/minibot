/**
 * 对话页面的主体：上面是可以滚动的消息，下面是固定的输入框。
 * 新消息出现时，只有用户本来就在底部才自动滚到底（DESIGN.md「Motion」一节），往上翻着看时不打扰。
 */
import { type ReactNode, type UIEvent, useLayoutEffect, useRef } from "react";

/**
 * @param props.footer 输入框以及它上面的提示，固定在底部
 */
export function ChatPane({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // 每次渲染后（新消息、流式输出追加文字）把滚动位置和「是否在底部」同步一次。
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  });
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-content px-4 pt-6 pb-4 md:px-6">{children}</div>
      </div>
      <div className="mx-auto w-full max-w-content px-4 pb-4 md:px-6">{footer}</div>
    </div>
  );
}
