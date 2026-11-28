import { sdkModelProviderForRoute } from "@doolittle/contracts/model-route";
import { getRuntimeModelSettings } from "@doolittle/provider-transport";
import {
  type IAgentRuntime,
  ModelType,
  NoModelProviderConfiguredError,
  type ResearchParams,
  type ResearchResult,
} from "@elizaos/core";

export const DOOLITTLE_MODEL_ROUTER_PRIORITY = 1_000;

const DOOLITTLE_MODEL_ROUTER_PROVIDER = "doolittle-runtime";

export function resolveSelectedModelProviderPlugin(
  provider: string | undefined,
  anthropicAuthMode?: unknown,
): string | undefined {
  return sdkModelProviderForRoute(provider, anthropicAuthMode === "claude-cli");
}

function resolveRuntimeModelProviderPlugin(
  runtime: IAgentRuntime,
): string | undefined {
  return resolveSelectedModelProviderPlugin(
    getRuntimeModelSettings(runtime).provider,
    runtime.getSetting("ANTHROPIC_AUTH_MODE"),
  );
}

function createSelectedProviderResearchModel() {
  return async (
    runtime: IAgentRuntime,
    params: ResearchParams,
  ): Promise<ResearchResult> => {
    const provider = resolveRuntimeModelProviderPlugin(runtime);
    if (!provider || provider === DOOLITTLE_MODEL_ROUTER_PROVIDER) {
      throw new NoModelProviderConfiguredError(
        "Doolittle has no active research provider. Choose OpenAI or Eliza Cloud in Settings.",
      );
    }
    return runtime.useModel(ModelType.RESEARCH, params, provider);
  };
}

/**
 * Text generation is pinned through upstream ELIZA_BRAIN_PROVIDER dispatch.
 * RESEARCH is outside that text-model override, so this remains the one live
 * product-route adapter registered by Doolittle.
 */
export function createSelectedProviderModels() {
  return {
    [ModelType.RESEARCH]: createSelectedProviderResearchModel(),
  };
}
