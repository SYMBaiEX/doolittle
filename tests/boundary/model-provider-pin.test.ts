import { ElizaError } from "@elizaos/core";
import { expect, it, vi } from "vitest";
import { applyLinkedProviderSettings } from "../../packages/agent/src/runtime/bootstrap/env/plugin-settings/linked-provider";
import type { PluginSettings } from "../../packages/agent/src/runtime/bootstrap/env/plugin-settings/types";
import { DOOLITTLE_UNCONFIGURED_BRAIN_PROVIDER } from "../../packages/agent/src/runtime/linked-provider-accounts/brain-provider";
import { buildProviderFailureMessage } from "../../packages/agent/src/runtime/linked-provider-accounts/messages";
import {
  buildProviderRuntimeSettings,
  syncProviderSettings,
} from "../../packages/agent/src/runtime/linked-provider-accounts/model-settings";

function context(offlineBootstrapMode = false) {
  return {
    config: {
      claudeCodeCliFallback: true,
      elizaCloudEnabled: false,
      elizaCloudSmallModel: "small",
      offlineBootstrapMode,
    },
    runtime: {
      getSetting: () => undefined,
      setSetting: vi.fn(),
    },
    services: {
      settings: {
        get: () => ({}),
      },
    },
  };
}

function settings(provider: string) {
  return {
    model: {
      provider,
      model: "selected-model",
      baseUrl: "",
      temperature: 0.4,
      maxTokens: 1200,
    },
  } as never;
}

function dependencies() {
  return {
    claudeCodeAccessTokenIsExpiring: vi.fn(() => false),
    getLinkedClaudeCodeCredentials: vi.fn(() => undefined),
    hasReadyOfficialClaudeAccount: vi.fn(() => false),
  } as never;
}

it.each([
  ["codex", "codex-cli"],
  ["elizacloud", "elizaOSCloud"],
  ["openai", "openai"],
  ["anthropic", "anthropic"],
  ["ollama", "ollama"],
])("writes the upstream brain pin for %s", (provider, pin) => {
  const runtimeSettings = buildProviderRuntimeSettings(
    context() as never,
    settings(provider),
    dependencies(),
  );
  expect(runtimeSettings.get("ELIZA_BRAIN_PROVIDER")).toBe(pin);
});

it("syncs the brain pin into runtime settings when a route is selected", () => {
  const executionContext = context();
  syncProviderSettings(executionContext as never, settings("codex"));
  expect(executionContext.runtime.setSetting).toHaveBeenCalledWith(
    "ELIZA_BRAIN_PROVIDER",
    "codex-cli",
  );
});

it("fails closed rather than falling over when the product route is empty", () => {
  const runtimeSettings = buildProviderRuntimeSettings(
    context() as never,
    settings(""),
    dependencies(),
  );
  expect(runtimeSettings.get("ELIZA_BRAIN_PROVIDER")).toBe(
    DOOLITTLE_UNCONFIGURED_BRAIN_PROVIDER,
  );
});

it("keeps offline bootstrap behind its local fallback handler", () => {
  const runtimeSettings = buildProviderRuntimeSettings(
    context(true) as never,
    settings("ollama"),
    dependencies(),
  );
  expect(runtimeSettings.get("ELIZA_BRAIN_PROVIDER")).toBe("doolittle-runtime");
});

it("maps strict-pin failure without exposing upstream implementation instructions", () => {
  const error = new ElizaError(
    'The selected model provider "openai" has no TEXT_LARGE handler. Load its plugin or clear ELIZA_BRAIN_PROVIDER.',
    {
      code: "MODEL_PROVIDER_PIN_UNAVAILABLE",
      context: {
        provider: "openai",
        modelType: "TEXT_LARGE",
        setting: "ELIZA_BRAIN_PROVIDER",
      },
    },
  );

  const message = buildProviderFailureMessage(
    "openai",
    "selected-model",
    error,
  );
  expect(message).toContain("has no loaded TEXT_LARGE handler");
  expect(message).toContain("Choose another provider in Settings");
  expect(message).not.toContain("ELIZA_BRAIN_PROVIDER");
});

it("preserves the established no-provider copy through the fail-closed pin", () => {
  const error = new ElizaError("pin unavailable", {
    code: "MODEL_PROVIDER_PIN_UNAVAILABLE",
    context: {
      provider: DOOLITTLE_UNCONFIGURED_BRAIN_PROVIDER,
      modelType: "TEXT_LARGE",
    },
  });

  expect(buildProviderFailureMessage("openai", "selected-model", error)).toBe(
    "Doolittle has no active model provider. Choose one in Settings.",
  );
});

it("writes the same brain pin into startup plugin settings", () => {
  const pluginSettings = {} as PluginSettings;
  applyLinkedProviderSettings(
    pluginSettings,
    {
      elizaCloudEnabled: false,
      elizaCloudApiKey: "",
      elizaCloudBaseUrl: "",
      openAiApiKey: "",
      anthropicApiKey: "",
      claudeCodeCliFallback: true,
      offlineBootstrapMode: false,
    } as never,
    {
      model: { provider: "codex", model: "selected-model" },
    } as never,
    { linkedCredentials: {} } as never,
  );

  expect(pluginSettings.ELIZA_BRAIN_PROVIDER).toBe("codex-cli");
});
