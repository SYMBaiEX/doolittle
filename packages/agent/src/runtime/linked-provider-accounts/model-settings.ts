import { DEFAULT_MODEL_ROUTE } from "@doolittle/contracts";
import type { LinkedModelProviderId } from "@doolittle/contracts/model-route";
import { listProviderAccounts } from "@elizaos/auth/auth/credentials";
import type { AgentExecutionContext } from "../chat";
import {
  claudeCodeAccessTokenIsExpiring,
  getLinkedClaudeCodeCredentials,
} from "../native/account-auth";
import { getOfficialAccountStoragePolicy } from "../native/account-auth/store";
import { brainProviderPinForRoute } from "./brain-provider";
import { resolveCloudApiBaseUrl } from "./cloud-url";
import { normalizeElizaCloudBaseUrl } from "./messages";

type ProviderRuntimeSettingValue = string | boolean | null;

function resolveOpenAiReasoningEffort(
  provider: string,
  reasoningEffort: unknown,
): "minimal" | "low" | "medium" | "high" | null {
  if (provider !== "openai") {
    return null;
  }

  return reasoningEffort === "minimal" ||
    reasoningEffort === "low" ||
    reasoningEffort === "medium" ||
    reasoningEffort === "high"
    ? reasoningEffort
    : null;
}

interface ProviderRuntimeSettingsDependencies {
  claudeCodeAccessTokenIsExpiring: typeof claudeCodeAccessTokenIsExpiring;
  getLinkedClaudeCodeCredentials: typeof getLinkedClaudeCodeCredentials;
  hasReadyOfficialClaudeAccount: () => boolean;
}

/**
 * The official Anthropic plugin resolves OAuth execution through the account
 * pool bridge, so any usable subscription account — including one saved by an
 * in-app sign-in under its own id — is enough for native execution. The
 * linked-credential lookup only covers the legacy record and CLI artifacts,
 * which an in-app sign-in never writes.
 */
export function hasReadyOfficialClaudeAccount(
  listAccounts: typeof listProviderAccounts = listProviderAccounts,
  storagePolicy: typeof getOfficialAccountStoragePolicy = getOfficialAccountStoragePolicy,
): boolean {
  let accounts: ReturnType<typeof listProviderAccounts>;
  try {
    accounts = listAccounts("anthropic-subscription", storagePolicy());
  } catch {
    return false;
  }
  const now = Date.now();
  return accounts.some((account) => {
    if (!account.credentials.access.trim()) return false;
    return (
      account.credentials.expires > now || Boolean(account.credentials.refresh)
    );
  });
}

const providerRuntimeSettingsDependencies: ProviderRuntimeSettingsDependencies =
  {
    claudeCodeAccessTokenIsExpiring,
    getLinkedClaudeCodeCredentials,
    hasReadyOfficialClaudeAccount,
  };

export type ProviderRuntimeSettingsContext = Pick<
  AgentExecutionContext,
  "config" | "runtime"
> & {
  services: {
    settings: Pick<AgentExecutionContext["services"]["settings"], "get">;
  };
};

export function resolveDefaultProviderModel(
  context: AgentExecutionContext,
  provider: LinkedModelProviderId,
): string {
  if (provider === "codex") {
    return DEFAULT_MODEL_ROUTE.model;
  }
  if (provider === "elizacloud") {
    return context.config.elizaCloudLargeModel;
  }
  return context.config.anthropicLargeModel;
}

export function resolveDefaultProviderBaseUrl(
  provider: LinkedModelProviderId,
): string {
  if (provider === "codex") {
    return DEFAULT_MODEL_ROUTE.baseUrl;
  }
  if (provider === "elizacloud") {
    return resolveCloudApiBaseUrl();
  }
  return "";
}

export function syncProviderSettings(
  context: AgentExecutionContext,
  settings: ReturnType<AgentExecutionContext["services"]["settings"]["get"]>,
): void {
  for (const [key, value] of buildProviderRuntimeSettings(context, settings)) {
    context.runtime.setSetting(key, value);
  }
}

function withBrainProviderPin(
  context: ProviderRuntimeSettingsContext,
  runtimeSettings: Map<string, ProviderRuntimeSettingValue>,
  provider: string,
): Map<string, ProviderRuntimeSettingValue> {
  runtimeSettings.set(
    "ELIZA_BRAIN_PROVIDER",
    brainProviderPinForRoute({
      provider,
      anthropicAuthMode: runtimeSettings.get("ANTHROPIC_AUTH_MODE"),
      offlineBootstrapMode: context.config.offlineBootstrapMode,
    }),
  );
  return runtimeSettings;
}

/**
 * Produces the runtime settings a provider adapter needs for one route.
 * Callers that persist a route write these values to the runtime; model turns
 * use the same map through the request-scoped settings accessor instead.
 */
export function buildProviderRuntimeSettings(
  context: ProviderRuntimeSettingsContext,
  settings: ReturnType<
    ProviderRuntimeSettingsContext["services"]["settings"]["get"]
  >,
  dependencies: ProviderRuntimeSettingsDependencies = providerRuntimeSettingsDependencies,
): Map<string, ProviderRuntimeSettingValue> {
  const runtimeSettings = new Map<string, ProviderRuntimeSettingValue>([
    ["runtimeSettings", JSON.stringify(settings)],
  ]);

  const provider = settings.model.provider;
  const model = settings.model.model;
  const baseUrl = settings.model.baseUrl;

  // Keep an explicit shadow entry for every provider route. Turn scopes fall
  // back to bootstrap settings when a key is absent, which could otherwise
  // leak a previously selected OpenAI effort into a cleared value or a
  // different provider's turn.
  runtimeSettings.set(
    "OPENAI_REASONING_EFFORT",
    resolveOpenAiReasoningEffort(provider, settings.model.reasoningEffort),
  );

  // A non-Cloud primary route must not disable an explicitly configured
  // Eliza Cloud provider used by secondary model types such as RESEARCH.
  runtimeSettings.set(
    "ELIZAOS_CLOUD_ENABLED",
    provider === "elizacloud" || context.config.elizaCloudEnabled
      ? "true"
      : "false",
  );

  if (provider === "elizacloud") {
    const preservedSmallModel =
      context.runtime.getSetting("ELIZAOS_CLOUD_SMALL_MODEL") ||
      context.config.elizaCloudSmallModel;
    runtimeSettings.set(
      "ELIZAOS_CLOUD_SMALL_MODEL",
      String(preservedSmallModel),
    );
    runtimeSettings.set("ELIZAOS_CLOUD_LARGE_MODEL", model);
    runtimeSettings.set(
      "ELIZAOS_CLOUD_BASE_URL",
      normalizeElizaCloudBaseUrl(baseUrl),
    );
    return withBrainProviderPin(context, runtimeSettings, provider);
  }

  if (provider === "anthropic" || provider === "claude-code") {
    const linkedClaude =
      provider === "claude-code"
        ? dependencies.getLinkedClaudeCodeCredentials()
        : undefined;
    const linkedClaudeReady =
      Boolean(
        linkedClaude?.accessToken?.trim() &&
          (!linkedClaude.expiresAt ||
            !dependencies.claudeCodeAccessTokenIsExpiring(
              linkedClaude.expiresAt,
            )),
      ) ||
      (provider === "claude-code" &&
        dependencies.hasReadyOfficialClaudeAccount());
    runtimeSettings.set("ANTHROPIC_SMALL_MODEL", model);
    runtimeSettings.set("ANTHROPIC_LARGE_MODEL", model);
    runtimeSettings.set("ANTHROPIC_BASE_URL", baseUrl);
    runtimeSettings.set(
      "ANTHROPIC_AUTH_MODE",
      provider === "anthropic"
        ? "apikey"
        : linkedClaudeReady
          ? "oauth"
          : context.config.claudeCodeCliFallback
            ? "claude-cli"
            : "oauth",
    );
    return withBrainProviderPin(context, runtimeSettings, provider);
  }

  if (provider === "devin") {
    return withBrainProviderPin(context, runtimeSettings, provider);
  }

  if (provider === "ollama") {
    // The native Ollama adapter has separate model slots for different Eliza
    // model types. A desktop route selection is the user's source of truth,
    // so keep every text slot aligned with the selected model instead of
    // leaving the startup `.env` defaults (commonly Granite) active after a
    // model change.
    for (const key of [
      "OLLAMA_NANO_MODEL",
      "OLLAMA_SMALL_MODEL",
      "OLLAMA_MEDIUM_MODEL",
      "OLLAMA_LARGE_MODEL",
      "OLLAMA_MEGA_MODEL",
      "OLLAMA_RESPONSE_HANDLER_MODEL",
      "OLLAMA_SHOULD_RESPOND_MODEL",
      "OLLAMA_ACTION_PLANNER_MODEL",
      "OLLAMA_PLANNER_MODEL",
    ]) {
      runtimeSettings.set(key, model);
    }
    if (baseUrl.trim()) {
      runtimeSettings.set("OLLAMA_API_ENDPOINT", baseUrl);
    }
    return withBrainProviderPin(context, runtimeSettings, provider);
  }

  if (provider === "codex") {
    runtimeSettings.set("CODEX_MODEL", model);
    runtimeSettings.set(
      "CODEX_BASE_URL",
      "https://chatgpt.com/backend-api/codex",
    );
    return withBrainProviderPin(context, runtimeSettings, provider);
  }

  runtimeSettings.set("OPENAI_SMALL_MODEL", model);
  runtimeSettings.set("OPENAI_LARGE_MODEL", model);
  runtimeSettings.set("OPENAI_BASE_URL", baseUrl);
  return withBrainProviderPin(context, runtimeSettings, provider);
}
