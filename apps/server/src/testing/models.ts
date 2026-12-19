/**
 * 只给测试用：假的模型。`testModels` 是 `testDeps` 用的模型运行时，`loginableProvider` 是可以走接入流程的假 provider。正式代码不引用。
 * 模型都是 pi 的 faux 模型，不需要网络和凭证。
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  envApiKeyAuth,
  fauxProvider,
  type Provider,
  type ProviderAuthInteraction,
} from "@earendil-works/pi-ai";
import { createModels, type Models } from "#core/llm/llm.ts";

let sharedModels: Promise<Models> | undefined;

/**
 * 一个测试进程共用一份模型运行时：只有两个假模型 `faux/m` 和 `faux/m2`，凭证目录是空的临时目录，不读这台机器上的配置。
 */
export function testModels(): Promise<Models> {
  sharedModels ??= createModels(mkdtempSync(join(tmpdir(), "minibot-test-pi-"))).then((models) => {
    const faux = fauxProvider({ provider: "faux", models: [{ id: "m" }, { id: "m2" }] });
    models.registerNativeProvider(faux.provider);
    return models;
  });
  return sharedModels;
}

/**
 * 一个可以走接入流程的假 provider，接入模型的测试用 `models.registerNativeProvider` 注册它：模型是假的（同 `fauxProvider`），
 * 登录、存凭证、判断是否已接入走的都是 pi 真的那一套。API key 方式是 pi 标准的一步密钥输入，也认环境变量 `envVar`。
 * @param options.oauth 账号登录的过程：用 `interaction` 提问和通知，正常返回就是登录成功，抛错就是失败。不给就只有 API key 一种方式
 */
export function loginableProvider(options: {
  id: string;
  name: string;
  models: string[];
  envVar: string;
  oauth?: ((interaction: ProviderAuthInteraction) => Promise<void>) | undefined;
}): Provider {
  const { oauth } = options;
  const faux = fauxProvider({ provider: options.id, models: options.models.map((id) => ({ id })) });
  return {
    ...faux.provider,
    name: options.name,
    auth: {
      apiKey: envApiKeyAuth(`${options.name} API key`, [options.envVar]),
      ...(oauth && {
        oauth: {
          name: `${options.name} 订阅`,
          login: async (interaction) => {
            await oauth(interaction);
            return { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3600_000 };
          },
          refresh: async (credential) => credential,
          toAuth: async (credential) => ({ apiKey: credential.access }),
        },
      }),
    },
  };
}
