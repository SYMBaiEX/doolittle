import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuredAccountStrategyForProvider } from "@elizaos/auth/accounts";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { EnvConfig } from "../../packages/agent/src/types/index";

const root = mkdtempSync(join(tmpdir(), "doolittle-custom-endpoint-pool-"));
const customBaseUrl = "https://proxy.example.com/v1";
const envKeys = [
  "DOOLITTLE_DATA_DIR",
  "ELIZA_HOME",
  "ELIZA_STATE_DIR",
  "ELIZA_VAULT_PASSPHRASE",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "OPENAI_BASE_URL",
] as const;
const previousEnv = Object.fromEntries(
  envKeys.map((key) => [key, process.env[key]]),
) as Record<(typeof envKeys)[number], string | undefined>;

let accountPool: typeof import("../../packages/agent/src/runtime/native/account-pool/index");
let models: typeof import("../../packages/agent/src/server/routes/runtime/models");
let directApi: typeof import("../../packages/agent/src/runtime/linked-provider-accounts/direct-api");

function runtimeSettingsHarness() {
  const values = new Map<string, string | boolean | number>();
  return {
    values,
    runtime: {
      getSetting(key: string) {
        return values.get(key) ?? null;
      },
      setSetting(
        key: string,
        value: string | boolean | number | null,
        _secret = false,
      ) {
        if (value === null) values.delete(key);
        else values.set(key, value);
      },
    },
  };
}

function config(): EnvConfig {
  return {
    offlineBootstrapMode: false,
    openAiApiKey: "bootstrap-openai-key",
    openAiBaseUrl: "https://api.openai.com/v1",
    openAiModel: "gpt-5",
    anthropicLargeModel: "claude-sonnet-4-5",
    anthropicSmallModel: "claude-haiku-4-5",
  } as EnvConfig;
}

beforeAll(async () => {
  process.env.DOOLITTLE_DATA_DIR = root;
  process.env.ELIZA_HOME = root;
  process.env.ELIZA_STATE_DIR = root;
  process.env.ELIZA_VAULT_PASSPHRASE = "boundary-test-passphrase";
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_BASE_URL;
  accountPool = await import(
    "../../packages/agent/src/runtime/native/account-pool/index"
  );
  models = await import(
    "../../packages/agent/src/server/routes/runtime/models"
  );
  directApi = await import(
    "../../packages/agent/src/runtime/linked-provider-accounts/direct-api"
  );
  accountPool.initializeDoolittleAccountPool(root, {
    provider: "openai",
    baseUrl: customBaseUrl,
  });
});

afterAll(() => {
  for (const key of envKeys) {
    const value = previousEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(root, { recursive: true, force: true });
});

it("pins a custom endpoint to its own pool key for materialization and live discovery", async () => {
  accountPool.importDoolittleApiAccount(
    "openai-api",
    "preexisting-openai",
    "Pre-existing OpenAI account",
    "preexisting-openai-key",
  );
  accountPool.importDoolittleApiAccount(
    "openai-api",
    accountPool.CUSTOM_OPENAI_ENDPOINT_ACCOUNT_ID,
    "Custom OpenAI-compatible endpoint",
    "custom-endpoint-key",
  );

  await accountPool.applyAccountPoolApiCredentials({
    activeBackend: "openai",
    modelRoute: { provider: "openai", baseUrl: customBaseUrl },
  });
  expect(process.env.OPENAI_API_KEY).toBe("custom-endpoint-key");
  // Desktop-first startup defers this projection until first use. Reapplying
  // through that path must retain the active custom-route pin even when the
  // caller does not repeat the whole model route.
  await accountPool.applyAccountPoolApiCredentials({ activeBackend: "openai" });
  expect(process.env.OPENAI_API_KEY).toBe("custom-endpoint-key");
  const runtimeCredential = runtimeSettingsHarness();
  runtimeCredential.runtime.setSetting(
    "OPENAI_API_KEY",
    "bootstrap-openai-key",
  );
  await directApi.syncDoolittleDirectApiRuntimeCredential(
    runtimeCredential.runtime,
    "openai",
  );
  expect(runtimeCredential.values.get("OPENAI_API_KEY")).toBe(
    "custom-endpoint-key",
  );

  const fetchImplementation = vi.fn(async () =>
    Response.json({
      data: [{ id: "custom-model", display_name: "Custom Model" }],
    }),
  ) as unknown as typeof fetch;
  const providers = await models.discoverModelProviders(
    config(),
    "openai",
    "custom-model",
    fetchImplementation,
    {},
    true,
    { activeBaseUrl: customBaseUrl },
  );

  expect(fetchImplementation).toHaveBeenCalledWith(
    "https://proxy.example.com/v1/models",
    expect.objectContaining({ headers: expect.any(Headers) }),
  );
  const init = vi.mocked(fetchImplementation).mock.calls[0]?.[1];
  if (!init) throw new Error("expected OpenAI discovery request options");
  expect((init.headers as Headers).get("authorization")).toBe(
    "Bearer custom-endpoint-key",
  );
  expect((init.headers as Headers).get("authorization")).not.toContain(
    "bootstrap-openai-key",
  );
  const openai = providers.find((provider) => provider.id === "openai");
  expect(openai).toMatchObject({
    baseUrl: customBaseUrl,
    ready: true,
    discovery: "live",
  });
  expect(openai?.models.some((model) => model.id === "custom-model")).toBe(
    true,
  );
});

it("keeps ordinary OpenAI pool precedence outside the custom endpoint route", async () => {
  await accountPool.applyAccountPoolApiCredentials({
    activeBackend: "openai",
    modelRoute: {
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
    },
  });
  expect(process.env.OPENAI_API_KEY).toBe("preexisting-openai-key");
});

it("fails closed instead of using a bootstrap key when the pinned account is unavailable", async () => {
  await accountPool.updateDoolittleAccount(
    "openai-api",
    accountPool.CUSTOM_OPENAI_ENDPOINT_ACCOUNT_ID,
    { enabled: false },
  );
  await accountPool.applyAccountPoolApiCredentials({
    activeBackend: "openai",
    modelRoute: { provider: "openai", baseUrl: customBaseUrl },
  });
  const runtimeCredential = runtimeSettingsHarness();
  runtimeCredential.runtime.setSetting(
    "OPENAI_API_KEY",
    "bootstrap-openai-key",
  );
  try {
    await directApi.syncDoolittleDirectApiRuntimeCredential(
      runtimeCredential.runtime,
      "openai",
    );
    expect(runtimeCredential.values.get("OPENAI_API_KEY")).toBe("");
    const fetchImplementation = vi.fn(async () =>
      Response.json({ data: [{ id: "should-not-be-discovered" }] }),
    ) as unknown as typeof fetch;
    const providers = await models.discoverModelProviders(
      config(),
      "openai",
      "custom-model",
      fetchImplementation,
      {},
      true,
      { activeBaseUrl: customBaseUrl },
    );
    const openai = providers.find((provider) => provider.id === "openai");
    expect(fetchImplementation).not.toHaveBeenCalled();
    expect(openai?.ready).toBe(false);
    expect(openai?.detail).toContain(
      "No enabled direct API account is selectable",
    );
  } finally {
    await accountPool.updateDoolittleAccount(
      "openai-api",
      accountPool.CUSTOM_OPENAI_ENDPOINT_ACCOUNT_ID,
      { enabled: true },
    );
  }
});

it("preserves configured pool strategies across credential projection", async () => {
  accountPool.setDoolittleAccountPoolStrategy("openai-api", "least-used");
  await accountPool.applyAccountPoolApiCredentials({
    activeBackend: "openai",
    modelRoute: { provider: "openai", baseUrl: customBaseUrl },
  });
  expect(configuredAccountStrategyForProvider("openai-api")).toBe("least-used");
});
