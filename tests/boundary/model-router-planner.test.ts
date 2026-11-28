import { type IAgentRuntime, ModelType } from "@elizaos/core";
import { expect, it, vi } from "vitest";
import { createSelectedProviderModels } from "../../packages/plugins/doolittle-plugin/model-router";

it("passes planner output through unchanged for the upstream planner parser", async () => {
  const legacyJsonPlannerOutput = JSON.stringify({
    thought: "Read the file before answering.",
    toolCalls: [{ name: "READ_FILE", args: { path: "README.md" } }],
    messageToUser: "I will read the file first.",
    completed: true,
  });
  const useModel = vi.fn().mockResolvedValue(legacyJsonPlannerOutput);
  const runtime = {
    getSetting: (key: string) =>
      key === "runtimeSettings"
        ? JSON.stringify({ model: { provider: "openai" } })
        : undefined,
    useModel,
  } as unknown as IAgentRuntime;

  const handler = createSelectedProviderModels()[ModelType.ACTION_PLANNER];
  expect(handler).toBeTypeOf("function");
  await expect(handler(runtime, { prompt: "plan" })).resolves.toBe(
    legacyJsonPlannerOutput,
  );
  expect(useModel).toHaveBeenCalledWith(
    ModelType.ACTION_PLANNER,
    { prompt: "plan" },
    "openai",
  );
});
