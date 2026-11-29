import { brainProviderPinForRoute } from "../../../linked-provider-accounts/brain-provider";
import { getStoredElizaCloudCredentials } from "../../../native/account-auth/store";
import type {
  BuildPluginSettingsDependencies,
  EnvConfig,
  PluginSettings,
  RuntimeSettings,
} from "./types";

export function applyLinkedProviderSettings(
  settings: PluginSettings,
  config: EnvConfig,
  runtimeSettings: RuntimeSettings,
  dependencies: BuildPluginSettingsDependencies,
): void {
  const modelProvider = runtimeSettings.model.provider;
  const linkedElizaCloud =
    dependencies.linkedCredentials?.elizaCloud ??
    (modelProvider === "elizacloud"
      ? getStoredElizaCloudCredentials()
      : undefined);

  if (linkedElizaCloud?.apiKey) {
    settings.ELIZAOS_CLOUD_API_KEY = linkedElizaCloud.apiKey;
    settings.ELIZAOS_CLOUD_ENABLED = "true";
    settings.ELIZAOS_CLOUD_BASE_URL =
      linkedElizaCloud.baseUrl || config.elizaCloudBaseUrl;
  } else if (
    (config.elizaCloudEnabled || modelProvider === "elizacloud") &&
    config.elizaCloudApiKey
  ) {
    // An explicitly enabled Cloud account can back secondary model types
    // (such as ModelType.RESEARCH) even when another provider is the primary
    // text route. The default false flag keeps dormant keys out of runtime.
    settings.ELIZAOS_CLOUD_API_KEY = config.elizaCloudApiKey;
  }

  if (modelProvider === "codex") {
    settings.CODEX_MODEL = runtimeSettings.model.model;
    settings.CODEX_BASE_URL = "https://chatgpt.com/backend-api/codex";
  }

  // The official account-pool bridge can materialize direct API credentials
  // after EnvConfig is parsed. This bootstrap boundary intentionally observes
  // that runtime credential projection; request/status surfaces must not.
  const openAiApiKey = process.env.OPENAI_API_KEY || config.openAiApiKey;
  if (openAiApiKey) {
    settings.OPENAI_API_KEY = openAiApiKey;
  }

  if (modelProvider === "claude-code") {
    // The execution settings resolve Claude credentials only for an actual
    // Claude request. Shell startup must never open the account vault.
    settings.ANTHROPIC_AUTH_MODE = dependencies.linkedCredentials?.claudeCode
      ?.accessToken
      ? "oauth"
      : config.claudeCodeCliFallback
        ? "claude-cli"
        : "oauth";
  } else {
    const anthropicApiKey =
      process.env.ANTHROPIC_API_KEY || config.anthropicApiKey;
    if (anthropicApiKey) settings.ANTHROPIC_API_KEY = anthropicApiKey;
  }

  // Startup settings must carry the same strict provider pin as request-scoped
  // turns; otherwise background text-model calls can fall back by priority
  // before the first route synchronization.
  settings.ELIZA_BRAIN_PROVIDER = brainProviderPinForRoute({
    provider: modelProvider,
    anthropicAuthMode: settings.ANTHROPIC_AUTH_MODE,
    offlineBootstrapMode: config.offlineBootstrapMode,
  });
}
