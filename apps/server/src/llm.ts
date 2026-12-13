/**
 * server 端与 pi 的全部接触面：用 pi 的 `ModelRuntime` 读取 `<数据目录>/pi` 里的凭证和模型目录，
 * 实现 runner 的 `streamProxy` 所请求的 `POST /api/stream`。
 *
 * 转发不做协议转换：上游返回的是 pi 的统一事件，这里只去掉每条事件里的 `partial`（runner 会自己拼），
 * 按 `data: <JSON>` 一行一条写回。模型以 server 的目录为准，runner 传来的模型对象只取 `provider` 和 `id`。
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  AssistantMessageEvent,
  Context,
  SimpleStreamOptions,
  Usage,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { JobModel } from "@minibot/protocol";

// minibot 的数据目录：环境变量 `MINIBOT_HOME`，默认 `~/.minibot`。测试和同机起多个实例时用环境变量隔开。
const dataDir = process.env.MINIBOT_HOME ?? join(homedir(), ".minibot");

/** pi 的模型运行时。别的文件只用这个名字，不直接引用 pi。 */
export type Models = ModelRuntime;

/**
 * 创建模型运行时。凭证在 `<dir>/auth.json`，自定义模型在 `<dir>/models.json`，不读这台机器上 pi 自己的配置。
 * @param dir pi 配置所在目录，默认 `<数据目录>/pi`
 */
export function createModels(dir = join(dataDir, "pi")): Promise<Models> {
  return ModelRuntime.create({
    authPath: join(dir, "auth.json"),
    modelsPath: join(dir, "models.json"),
  });
}

/**
 * 按 `provider/id` 查模型，转成下发给 runner 的元数据。去掉 `headers`：自定义模型可能把密钥写在里面。
 * @returns 找不到时返回 `undefined`
 */
export function findJobModel(models: ModelRuntime, ref: string): JobModel | undefined {
  const slash = ref.indexOf("/");
  const model = models.getModel(ref.slice(0, slash), ref.slice(slash + 1));
  if (!model) return undefined;
  const { headers: _headers, ...rest } = model;
  return rest;
}

/**
 * 一个有效的任务令牌对应的内容。`session` 作为 pi 的 `sessionId` 发给上游，同一个 Bot 的同一个会话每次请求都相同：
 * 上游用它做路由和提示词缓存，opencode 没有它会直接拒绝请求。`onUsage` 在一次请求结束时（成功或失败）
 * 收到上游报告的用量，由调用方按任务累计。
 */
export type StreamGrant = { session: string; onUsage: (usage: Usage) => void };

/**
 * 生成 `POST /api/stream` 的处理函数。
 * @param authorize 用任务令牌查出这次请求属于哪个会话、用量记在哪；令牌无效或任务已结束时返回 `undefined`，响应 401
 * @returns 收 `Request` 返回 `Response` 的函数。请求体不对响应 400；上游的失败作为流里的 `error` 事件返回。
 *   客户端断开时取消上游请求。
 */
export function streamHandler(
  models: ModelRuntime,
  authorize: (token: string) => StreamGrant | undefined,
): (req: Request) => Promise<Response> {
  return async (req) => {
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    const grant = authorize(token);
    if (!grant) return Response.json({ error: "任务令牌无效或任务已结束" }, { status: 401 });

    const body = await req.json().catch(() => undefined);
    const ref = body?.model;
    if (
      typeof ref?.provider !== "string" ||
      typeof ref?.id !== "string" ||
      !Array.isArray(body?.context?.messages)
    )
      return Response.json({ error: "请求体缺少 model 或 context" }, { status: 400 });
    const model = models.getModel(ref.provider, ref.id);
    if (!model)
      return Response.json(
        { error: `server 上没有模型 ${ref.provider}/${ref.id}` },
        { status: 400 },
      );

    const abort = new AbortController();
    req.signal.addEventListener("abort", () => abort.abort());
    // 请求体来自 runner 的 pi，context 已经是规范化后的消息列表，不带 systemPrompt 和 tools，再规范化一次不会变。
    const context: Context = { messages: body.context.messages };
    let events: AsyncIterator<AssistantMessageEvent>;
    try {
      const options = {
        ...pickOptions(body.options),
        sessionId: grant.session,
        signal: abort.signal,
      };
      events = models.streamSimple(model, context, options)[Symbol.asyncIterator]();
    } catch (error) {
      // 没有凭证时 pi 同步抛错，这时还没开始写流，可以直接返回错误状态码。
      return Response.json({ error: (error as Error).message }, { status: 502 });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await events.next();
        if (next.done) return controller.close();
        const event = next.value;
        if (event.type === "done") grant.onUsage(event.message.usage);
        if (event.type === "error") grant.onUsage(event.error.usage);
        const out = toProxyEvent(event);
        if (out) controller.enqueue(encoder.encode(`data: ${JSON.stringify(out)}\n\n`));
      },
      cancel() {
        abort.abort();
      },
    });
    return new Response(stream, {
      headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
    });
  };
}

// 只转发影响生成结果的选项。headers、metadata 这类会原样发给上游的字段不收；sessionId 由 server 按任务定，也不收。
function pickOptions(options: unknown): SimpleStreamOptions {
  if (typeof options !== "object" || options === null) return {};
  const o = options as Record<string, unknown>;
  const keys = [
    "temperature",
    "samplingParams",
    "maxTokens",
    "reasoning",
    "cacheRetention",
    "thinkingBudgets",
    "maxRetryDelayMs",
  ] as const;
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
}

/**
 * 把 pi 的事件转成 `streamProxy` 认的格式（pi-agent-core 的 `ProxyAssistantMessageEvent`）：去掉 `partial`，
 * 签名和工具调用的 id、名称从 `partial` 里取出来单独放。
 */
function toProxyEvent(event: AssistantMessageEvent): object | undefined {
  switch (event.type) {
    case "start":
      return { type: "start" };
    case "text_start":
    case "thinking_start":
      return { type: event.type, contentIndex: event.contentIndex };
    case "text_delta":
    case "thinking_delta":
    case "toolcall_delta":
      return { type: event.type, contentIndex: event.contentIndex, delta: event.delta };
    case "text_end": {
      const block = event.partial.content[event.contentIndex];
      const signature = block?.type === "text" ? block.textSignature : undefined;
      return { type: event.type, contentIndex: event.contentIndex, contentSignature: signature };
    }
    case "thinking_end": {
      const block = event.partial.content[event.contentIndex];
      const signature = block?.type === "thinking" ? block.thinkingSignature : undefined;
      return { type: event.type, contentIndex: event.contentIndex, contentSignature: signature };
    }
    case "toolcall_start": {
      const block = event.partial.content[event.contentIndex];
      if (block?.type !== "toolCall") return undefined;
      return {
        type: event.type,
        contentIndex: event.contentIndex,
        id: block.id,
        toolName: block.name,
      };
    }
    case "toolcall_end":
      return { type: event.type, contentIndex: event.contentIndex, toolCall: event.toolCall };
    case "done":
      return { type: "done", reason: event.reason, usage: event.message.usage };
    case "error":
      return {
        type: "error",
        reason: event.reason,
        errorMessage: event.error.errorMessage,
        usage: event.error.usage,
      };
  }
}
