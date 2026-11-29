import type { IAgentRuntime } from "@elizaos/core";
import {
  type DirectApiProvider,
  ensureActiveDirectApiAccountCredentials,
  resolveDoolittleDirectApiCredential,
} from "../native/account-pool";
import { ensureDoolittleDirectApiPlugins } from "../native/plugin-registry/providers";
import { withLinkedProviderMutationLock } from "./mutation-lock";

export function deferDesktopDirectApiCredentials(): boolean {
  return (
    process.platform === "darwin" &&
    process.env.DOOLITTLE_DESKTOP_RUNTIME === "1"
  );
}

const prePoolRuntimeCredentialValues = new WeakMap<
  object,
  Map<string, string | boolean | null>
>();

/**
 * Keep the runtime-scoped key aligned with pool authority. Bootstrap settings
 * can predate account-pool materialization; without this shadow update the
 * OpenAI plugin prefers that stale launch key over the selected pool account.
 * When linked accounts exist but none are usable, clearing the runtime value is
 * deliberate fail-closed behavior rather than a fallback to the launch key.
 */
export async function syncDoolittleDirectApiRuntimeCredential(
  runtime: Pick<IAgentRuntime, "getSetting" | "setSetting">,
  provider: "openai" | "anthropic",
): Promise<void> {
  const providerId: DirectApiProvider =
    provider === "openai" ? "openai-api" : "anthropic-api";
  const settingKey =
    provider === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY";
  const resolution = await resolveDoolittleDirectApiCredential(providerId);
  const originals = prePoolRuntimeCredentialValues.get(runtime);
  if (resolution.source === "none") {
    if (originals?.has(settingKey)) {
      runtime.setSetting(settingKey, originals.get(settingKey) ?? null);
      originals.delete(settingKey);
    }
    return;
  }
  if (!originals?.has(settingKey)) {
    const values = originals ?? new Map<string, string | boolean | null>();
    const current = runtime.getSetting(settingKey);
    values.set(
      settingKey,
      typeof current === "number" ? String(current) : current,
    );
    prePoolRuntimeCredentialValues.set(runtime, values);
  }
  // An empty runtime value is intentional: the OpenAI plugin falls through to
  // process.env only when the runtime setting is absent, so deleting the key
  // would resurrect the launch credential this pool explicitly rejected.
  runtime.setSetting(settingKey, resolution.apiKey ?? "");
}

/** Keep managed-key access tied to an actual request for the selected model. */
export async function prepareDesktopDirectApiCredentials(
  runtime: IAgentRuntime,
  provider: string,
  signal?: AbortSignal,
): Promise<void> {
  if (
    process.env.DOOLITTLE_BOT_RUNTIME === "worker" ||
    (provider !== "openai" && provider !== "anthropic")
  ) {
    return;
  }
  if (!deferDesktopDirectApiCredentials()) {
    await syncDoolittleDirectApiRuntimeCredential(runtime, provider);
    if (provider === "openai") await ensureDoolittleDirectApiPlugins(runtime);
    return;
  }
  await withLinkedProviderMutationLock(runtime, async () => {
    signal?.throwIfAborted();
    await ensureActiveDirectApiAccountCredentials(provider);
    signal?.throwIfAborted();
    await syncDoolittleDirectApiRuntimeCredential(runtime, provider);
    signal?.throwIfAborted();
    if (provider === "openai") await ensureDoolittleDirectApiPlugins(runtime);
  });
}
