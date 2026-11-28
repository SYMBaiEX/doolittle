import { sdkModelProviderForRoute } from "@doolittle/contracts/model-route";

/**
 * Provider registration used by Doolittle's explicit offline-bootstrap text
 * handlers. Offline mode must keep those handlers in the dispatch path so they
 * can degrade to a local answer when the selected transport is unreachable.
 */
export const DOOLITTLE_OFFLINE_BOOTSTRAP_BRAIN_PROVIDER = "doolittle-runtime";

/**
 * A fail-closed pin for a missing or empty product route. upstream treats the
 * pin strictly, so this intentionally unregistered value prevents a corrupted
 * route from silently falling over to whichever provider has priority.
 */
export const DOOLITTLE_UNCONFIGURED_BRAIN_PROVIDER =
  "doolittle-unconfigured-provider";

/** Resolve the exact Eliza model-registry provider name for one product route. */
export function brainProviderPinForRoute(input: {
  provider: string | undefined;
  anthropicAuthMode?: unknown;
  offlineBootstrapMode?: boolean;
}): string {
  if (input.offlineBootstrapMode) {
    return DOOLITTLE_OFFLINE_BOOTSTRAP_BRAIN_PROVIDER;
  }
  return (
    sdkModelProviderForRoute(
      input.provider,
      input.anthropicAuthMode === "claude-cli",
    ) ?? DOOLITTLE_UNCONFIGURED_BRAIN_PROVIDER
  );
}
