/**
 * 由 server 执行的工具调用（runner 发 `call`）按种类交给谁处理，一种一行：hub 收到 `call` 后按 `tool` 查这张表（`HubOptions.calls`）。
 * `main.ts` 和测试的 `testing.ts` 都用这里的 `callHandlers` 建表，所以加一种工具只改这一处。
 *
 * hub 要先建好，`runs`、`routines` 这些模块才能建（它们用到 hub），所以表里的处理函数经 `deps()` 在被调用时才取依赖，
 * 不在建表时取。还没有处理函数的种类不写进表，hub 回失败「server 还不支持 xx 工具」。
 */
import type { Connections } from "./connections.ts";
import type { CallHandlers } from "#core/hub/hub.ts";
import type { Routines } from "./routines.ts";
import type { Skills } from "./skills.ts";
import type { TeamMemory } from "./team-memory.ts";

/** 处理函数用到的模块。各条功能接上时在这里加它们的模块（技能、连接、团队记忆）。 */
export type CallDeps = {
  routines: Routines;
  skills: Skills;
  connections: Connections;
  teamMemory: TeamMemory;
};

/**
 * 建 `call` 的处理函数表。
 * @param deps 被调用时才取的依赖：建表时这些模块还没建好
 */
export function callHandlers(deps: () => CallDeps): CallHandlers {
  return {
    routine: (source, args) => deps().routines.handle(source, args),
    skill: (source, args) => deps().skills.handle(source, args),
    mcp: (source, args) => deps().connections.handle(source, args),
    mcp_tool: (source, args) => deps().connections.callTool(source, args),
    team_memory: (source, args) => deps().teamMemory.handle(source, args),
  };
}
