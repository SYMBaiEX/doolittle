import { type IAgentRuntime, ModelType } from "@elizaos/core";
import { expect, it, vi } from "vitest";
import { createSelectedProviderModels } from "../../packages/plugins/doolittle-plugin/model-router";

function runtimeFor(provider: string, useModel: ReturnType<typeof vi.fn>) {
  return {
    getSetting: (key: string) =>
      key === "runtimeSettings"
        ? JSON.stringify({ model: { provider } })
        : undefined,
    useModel,
  } as unknown as IAgentRuntime;
}

it("registers only RESEARCH because upstream brain-pin dispatch owns text generation", () => {
  const models = createSelectedProviderModels();
  expect(Object.keys(models)).toEqual([ModelType.RESEARCH]);
  expect(models).not.toHaveProperty(ModelType.TEXT_LARGE);
  expect(models).not.toHaveProperty(ModelType.ACTION_PLANNER);
});

it("routes RESEARCH through the selected provider's SDK registration name", async () => {
  const result = {
    id: "research-1",
    text: "cited report",
    annotations: [],
    outputItems: [],
  };
  const useModel = vi.fn().mockResolvedValue(result);
  const runtime = runtimeFor("codex", useModel);
  const params = { input: "research this", tools: [] };
  const handler = createSelectedProviderModels()[ModelType.RESEARCH];

  await expect(handler(runtime, params)).resolves.toBe(result);
  expect(useModel).toHaveBeenCalledWith(
    ModelType.RESEARCH,
    params,
    "codex-cli",
  );
});

it("keeps the no-provider research failure user actionable", async () => {
  const useModel = vi.fn();
  const runtime = runtimeFor("", useModel);
  const handler = createSelectedProviderModels()[ModelType.RESEARCH];

  await expect(handler(runtime, { input: "research this" })).rejects.toThrow(
    "Doolittle has no active research provider. Choose OpenAI or Eliza Cloud in Settings.",
  );
  expect(useModel).not.toHaveBeenCalled();
});
