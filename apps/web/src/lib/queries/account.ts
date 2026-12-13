/**
 * 账号这一类数据的取法和改法：登录状态、登录登出、创建第一个账号、成员、邀请（PRD A-1、D-4）。
 * 登录状态放在缓存的 `keys.session` 下，全站从这里读「现在是谁」。
 */
import type { AccountBody, LoginBody, SignedIn } from "@minibot/protocol/api";
import { type QueryClient, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import { keys } from "@/lib/keys.ts";

/** 登录状态：还没有账号、没登录、已登录三种。网页打开时先取它。 */
export const sessionQuery = queryOptions({
  queryKey: keys.session,
  queryFn: () => api("GET /api/session"),
});

/** 成员列表。 */
export const membersQuery = queryOptions({
  queryKey: keys.members,
  queryFn: () => api("GET /api/members"),
});

/** 一条邀请是否还能用。邀请页打开时取，不用登录。 */
export const inviteQuery = (token: string) =>
  queryOptions({
    queryKey: keys.invite(token),
    queryFn: () => api("GET /api/invites/:token", { params: { token } }),
  });

// 登录成功：先丢掉缓存里要登录才能取的数据（可能是上一个登录的人留下的），再记下现在是谁。
// 登录状态和邀请是否有效不用登录就能取，而且这时页面可能正显示着它们，留着。
const PUBLIC_KEYS: unknown[] = [keys.session[0], keys.invite("")[0]];

function signedIn(client: QueryClient, session: SignedIn) {
  client.removeQueries({ predicate: (query) => !PUBLIC_KEYS.includes(query.queryKey[0]) });
  client.setQueryData(sessionQuery.queryKey, session);
}

/** 邮箱加密码登录。成功后登录状态变成已登录；邮箱或密码不对时失败原因是 server 给的那一句。 */
export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginBody) => api("POST /api/login", { body }),
    onSuccess: (session) => signedIn(client, session),
  });
}

/** 创建第一个账号并登录。 */
export function useSetup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AccountBody) => api("POST /api/setup", { body }),
    onSuccess: (session) => signedIn(client, session),
  });
}

/** 用邀请注册并登录。 */
export function useAcceptInvite(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AccountBody) =>
      api("POST /api/invites/:token/accept", { params: { token }, body }),
    onSuccess: (session) => signedIn(client, session),
  });
}

/** 登出。成功后登录状态变成没登录，外层据此显示登录页。 */
export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api("POST /api/logout"),
    onSuccess: () => client.setQueryData(sessionQuery.queryKey, { state: "signedOut" }),
  });
}

/** 生成一条邀请。链接由调用方用当前地址和返回的 `token` 拼。 */
export function useCreateInvite() {
  return useMutation({ mutationFn: () => api("POST /api/invites") });
}
