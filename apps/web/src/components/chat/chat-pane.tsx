/**
 * 对话页面的主体：上面是可以滚动的消息，下面是固定的输入框。
 * 新消息出现时，只有用户本来就在底部才自动滚到底（DESIGN.md「Motion」一节），往上翻着看时不打扰；
 * 例外是自己刚发了一条：这时总是回到底部，看得到自己的话和接下来的回复。
 * 翻到顶上时取更早的一页；更早的消息加在上面后，保持用户眼前的内容不动。
 * 不经过这里重新渲染的高度变化（窗口变窄、展开一条工具调用的输出）由 `ResizeObserver` 处理，同样只在底部时跟到底。
 * 是否在底部同时报给 `use-read-tracking.ts`：在底部才算读过（D3）。
 * 地址带 `?message=<id>` 时（从成果「跳到消息」来，D2）滚到那条消息：它不在已经取到的几页里时一页页往前取，直到找到或取完；
 * 取完还没有（消息已经不在了）就停在原处。定位一次之后从地址里去掉这个参数（锚点留着），之后照常跟到底部。
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { EventLine } from "@/components/chat/parts.tsx";
import { Button } from "@/components/ui/button.tsx";
import { MESSAGE_PARAM, messageAnchor } from "@/lib/paths.ts";
import { reportAtBottom } from "@/lib/use-read-tracking.ts";

/** 更早的消息。`loading` 是正在取，`error` 是上一次没取到的原因。 */
export type OlderMessages = {
  hasMore: boolean;
  loading: boolean;
  error?: string | undefined;
  onLoad: () => void;
};

/** 离顶部多近时开始取更早的一页，像素。 */
const LOAD_AT = 240;

/**
 * @param props.footer 输入框以及它上面的提示，固定在底部
 * @param props.older 有分页时给：翻到顶上时调 `onLoad`
 * @param props.firstId 当前最早一条消息的 id。它变了说明上面加了更早的消息，这时保持滚动位置
 * @param props.ownId 当前成员自己最近一条消息的 id。它变了说明自己刚发了一条，这时回到底部
 */
export function ChatPane({
  children,
  footer,
  older,
  firstId,
  ownId,
}: {
  children: ReactNode;
  footer: ReactNode;
  older?: OlderMessages | undefined;
  firstId?: string | undefined;
  ownId?: string | undefined;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // 上一次渲染后内容底部离可见区域顶部的距离，和那时最早一条消息的 id。
  const fromBottom = useRef(0);
  const lastFirstId = useRef(firstId);
  const lastOwnId = useRef(ownId);
  // 每次渲染后（新消息、流式输出追加文字、加了更早的消息）把滚动位置和「是否在底部」同步一次。
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (ownId !== lastOwnId.current) atBottom.current = true;
    lastOwnId.current = ownId;
    if (atBottom.current) el.scrollTop = el.scrollHeight;
    else if (firstId !== lastFirstId.current) el.scrollTop = el.scrollHeight - fromBottom.current;
    lastFirstId.current = firstId;
    fromBottom.current = el.scrollHeight - el.scrollTop;
    reportAtBottom(atBottom.current);
  });
  useEffect(() => {
    const el = scroller.current;
    const content = el?.firstElementChild;
    if (!el || !content) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
      fromBottom.current = el.scrollHeight - el.scrollTop;
    });
    observer.observe(el);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const focusId = params.get(MESSAGE_PARAM);
  // 每次渲染后看一眼：要找的消息出来了就滚过去；还没有就再取一页更早的。
  useEffect(() => {
    if (!focusId) return;
    const target = document.getElementById(messageAnchor(focusId));
    // 去掉参数时保留锚点：凭证卡片要靠它滚到自己（secret-card.tsx），`setSearchParams` 会把它丢掉。
    const done = () => {
      const rest = new URLSearchParams(params);
      rest.delete(MESSAGE_PARAM);
      const search = rest.size > 0 ? `?${rest}` : "";
      void navigate({ search, hash }, { replace: true });
    };
    if (target) {
      atBottom.current = false;
      target.scrollIntoView({ block: "start" });
      const el = scroller.current;
      if (el) fromBottom.current = el.scrollHeight - el.scrollTop;
      done();
    } else if (older?.hasMore) {
      if (!older.loading && !older.error) older.onLoad();
    } else done();
  });
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    reportAtBottom(atBottom.current);
    fromBottom.current = el.scrollHeight - el.scrollTop;
    if (older?.hasMore && !older.loading && !older.error && el.scrollTop < LOAD_AT) older.onLoad();
  };
  return (
    // `data-drop-zone`：输入框把拖到这里的文件当附件，提示也盖在这一层上（composer.tsx）。
    <div data-drop-zone className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {/* `relative`：消息的锚点是绝对定位的，要以这里为参照，`scrollIntoView` 才会滚动这个区域。 */}
        <div className="relative mx-auto max-w-content px-4 pt-6 pb-4 md:px-6">
          {older?.hasMore && (
            <div className="flex flex-col items-center gap-2 pb-5">
              {older.error && <EventLine>更早的消息没取到：{older.error}</EventLine>}
              {/* 按钮和「正在读取」放在同样高的一行里，换来换去时下面的内容不动。 */}
              <div className="flex h-8 items-center">
                {older.loading ? (
                  <EventLine>正在读取更早的消息</EventLine>
                ) : (
                  <Button
                    variant={older.error ? "outline" : "ghost"}
                    size="sm"
                    onClick={older.onLoad}
                  >
                    {older.error ? "重试" : "读取更早的消息"}
                  </Button>
                )}
              </div>
            </div>
          )}
          {children}
        </div>
      </div>
      <div className="mx-auto w-full max-w-content px-4 pb-4 md:px-6">{footer}</div>
    </div>
  );
}
