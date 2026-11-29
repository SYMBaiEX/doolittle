import type { BotDefinition } from "@doolittle/contracts/bots";
import type { IAgentRuntime, Plugin } from "@elizaos/core";
import type { CodexAuth } from "@elizaos/plugin-codex-cli";
import type { EnvConfig } from "../../../types/runtime";
import { requestWorkerHost } from "../../bootstrap/worker-host-rpc";
import { requireConversationWorkspace } from "../../workspace-scope";
import { refreshLinkedClaudeCodeCredentials } from "../account-auth";
import { getClaudeCodeAccountStatus } from "../account-auth/claude-code";
import { resolveDoolittleDirectApiCredential } from "../account-pool";
import {
  loadOfficialCodexAccountAuth,
  refreshOfficialCodexAccountAuth,
} from "./codex-account-auth";
import {
  createCodexReasoningBackend,
  createDoolittleCodexReasoningPlugin,
} from "./codex-reasoning";
import {
  createEvalModelInputObservationsPlugin,
  observeEvalModelInputUsage,
} from "./eval-model-input-observations";
import { recordEvalCodexModelCall } from "./eval-model-metrics";
import {
  createDoolittleOllamaUxPlugin,
  withOllamaTextReadiness,
} from "./local-ollama";
import {
  withOllamaEmbeddingReadiness,
  withOllamaEmbeddingStartupReadiness,
} from "./ollama-embedding-readiness";
import { createPlannerToolExposurePlugin } from "./planner-tool-exposure";
import { normalizePlugin } from "./support";

export async function loadProviderPlugins(
  config: EnvConfig,
  workerBot?: BotDefinition | null,
): Promise<Plugin[]> {
  const [
    { default: sqlPlugin },
    { pdfPlugin },
    { codexCliPlugin },
    { default: anthropicPlugin },
    { createClaudeCodePlugin },
    { default: elizaCloudPlugin },
    ollamaProviders,
    openAiProvider,
  ] = await Promise.all([
    import("@elizaos/plugin-sql"),
    import("@elizaos/plugin-pdf"),
    import("@elizaos/plugin-codex-cli"),
    import("@elizaos/plugin-anthropic"),
    import("@doolittle/plugin-claude-code"),
    import("@elizaos/plugin-elizacloud"),
    loadOllamaProviders(config),
    loadConfiguredOpenAiProvider(config),
  ]);

  const providers: Plugin[] = [
    normalizePlugin(sqlPlugin),
    normalizePlugin(pdfPlugin),
    createDoolittleCodexReasoningPlugin(normalizePlugin(codexCliPlugin), {
      ...(workerBot?.model.provider === "codex"
        ? {
            createBackend: (runtime: IAgentRuntime) =>
              createCodexReasoningBackend(runtime, {
                authPath: `${config.dataDir}/host-codex-auth-not-on-disk`,
                loadAuth: async () => {
                  const grant = await requestWorkerHost("codex.auth", null);
                  if (
                    !grant ||
                    typeof grant !== "object" ||
                    typeof (grant as Record<string, unknown>).accessToken !==
                      "string" ||
                    typeof (grant as Record<string, unknown>).accountId !==
                      "string"
                  ) {
                    throw new Error(
                      "The approved Codex account is unavailable.",
                    );
                  }
                  const value = grant as {
                    accessToken: string;
                    accountId: string;
                  };
                  return {
                    OPENAI_API_KEY: null,
                    auth_mode: "chatgpt",
                    last_refresh: new Date().toISOString(),
                    tokens: {
                      id_token: "",
                      access_token: value.accessToken,
                      refresh_token: "",
                      account_id: value.accountId,
                    },
                  } satisfies CodexAuth;
                },
                refreshAuth: async () => {
                  const grant = await requestWorkerHost("codex.auth", null);
                  if (
                    !grant ||
                    typeof grant !== "object" ||
                    typeof (grant as Record<string, unknown>).accessToken !==
                      "string" ||
                    typeof (grant as Record<string, unknown>).accountId !==
                      "string"
                  ) {
                    throw new Error(
                      "The approved Codex account is unavailable.",
                    );
                  }
                  const value = grant as {
                    accessToken: string;
                    accountId: string;
                  };
                  return {
                    OPENAI_API_KEY: null,
                    auth_mode: "chatgpt",
                    last_refresh: new Date().toISOString(),
                    tokens: {
                      id_token: "",
                      access_token: value.accessToken,
                      refresh_token: "",
                      account_id: value.accountId,
                    },
                  } satisfies CodexAuth;
                },
              }),
          }
        : workerBot
          ? {}
          : {
              // Host runtimes serve the default chat. In-app OAuth sign-in
              // lands in the official Eliza account store, which the upstream
              // CLI-file loader cannot see; bridge it here so a successful
              // sign-in can actually execute. CLI-store credentials keep
              // precedence, matching the account probe chain.
              createBackend: (runtime: IAgentRuntime) =>
                createCodexReasoningBackend(runtime, {
                  loadAuth: (path) => loadOfficialCodexAccountAuth(path),
                  refreshAuth: (currentAuth, path) =>
                    refreshOfficialCodexAccountAuth(currentAuth, path),
                }),
            }),
      observeUsage: recordEvalCodexModelCall,
      observeContext: observeEvalModelInputUsage,
    }),
    createEvalModelInputObservationsPlugin(),
    createPlannerToolExposurePlugin(),
    normalizePlugin(anthropicPlugin),
    createClaudeCodePlugin({
      enabled: true,
      allowCliFallback:
        workerBot?.model.provider === "claude-code" ||
        config.claudeCodeCliFallback,
      getStatus: workerBot
        ? () => ({
            provider: "claude-code",
            available: workerBot.model.provider === "claude-code",
            reusable: false,
            fallbackReady: workerBot.model.provider === "claude-code",
            detail: "Desktop-hosted Claude Code CLI",
          })
        : () => getClaudeCodeAccountStatus(),
      refreshCredentials: workerBot
        ? undefined
        : () => refreshLinkedClaudeCodeCredentials(),
      ...(workerBot?.model.provider === "claude-code"
        ? {
            invokeCliPrint: async (
              params: Parameters<
                typeof import("@doolittle/plugin-claude-code").invokeClaudeCodeCliPrint
              >[0],
            ) => {
              const { signal, ...payload } = params;
              const { sessionId } = requireConversationWorkspace();
              const result = await requestWorkerHost(
                "claude.invoke",
                { ...payload, sessionId },
                {
                  timeoutMs: 125_000,
                  signal,
                },
              );
              if (typeof result !== "string")
                throw new Error(
                  "The Claude Code host returned an invalid response.",
                );
              return result;
            },
          }
        : {}),
    }),
    normalizePlugin(elizaCloudPlugin),
  ];

  providers.push(...ollamaProviders);
  if (openAiProvider) providers.push(openAiProvider);
  return providers;
}

// This plugin-assembly boundary intentionally observes the official
// account-pool credential projection because accounts can be selected after
// EnvConfig is parsed. HTTP status/model routes remain launch-config only.
async function loadConfiguredOpenAiProvider(config: EnvConfig) {
  // Direct API accounts are materialized into the process environment by the
  // official Eliza account-pool adapter before plugin assembly. Treat that
  // native credential path the same as an explicit config key so the OpenAI
  // plugin is registered even when the key never came from `.env`.
  if (!config.openAiApiKey && !process.env.OPENAI_API_KEY?.trim()) return;
  const { openaiPlugin } = await import("@elizaos/plugin-openai");
  return normalizePlugin(openaiPlugin);
}

async function loadOllamaProviders(config: EnvConfig): Promise<Plugin[]> {
  if (!config.ollamaApiEndpoint?.trim()) return [];
  const { default: ollamaPlugin } = await import("@elizaos/plugin-ollama");
  const embeddingReadyPlugin = await withOllamaEmbeddingStartupReadiness(
    withOllamaEmbeddingReadiness(
      withOllamaTextReadiness(normalizePlugin(ollamaPlugin), config),
      config,
    ),
    config,
  );
  return [embeddingReadyPlugin, createDoolittleOllamaUxPlugin(config)];
}

/**
 * Hot-load providers whose credentials can arrive after runtime bootstrap.
 * Linked Anthropic is always registered; OpenAI is conditional because the
 * SDK plugin is only useful when a direct API credential is present.
 */
export async function ensureDoolittleDirectApiPlugins(
  runtime: Pick<IAgentRuntime, "plugins" | "registerPlugin">,
): Promise<void> {
  const resolution = await resolveDoolittleDirectApiCredential("openai-api");
  const apiKey =
    resolution.source === "none"
      ? process.env.OPENAI_API_KEY?.trim()
      : resolution.apiKey;
  if (!apiKey) return;
  if (runtime.plugins.some((plugin) => plugin.name === "openai")) return;
  const { openaiPlugin } = await import("@elizaos/plugin-openai");
  await runtime.registerPlugin(normalizePlugin(openaiPlugin));
}
