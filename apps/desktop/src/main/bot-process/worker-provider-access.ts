import type { BotDefinition } from "@doolittle/contracts/bots";
import type { invokeClaudeCodeCliPrint } from "@doolittle/plugin-claude-code";
import type { NamedWorkerAccess } from "./host-bridge";
import {
  assertClaudeSubscriptionAvailable,
  codexAccountId,
  type ProviderGrant,
  type SubscriptionStatusReader,
  type TokenResolver,
} from "./provider-connections";

export interface WorkerProviderAccessOptions {
  definition: BotDefinition;
  grant: ProviderGrant;
  generation: number;
  getCurrentDefinition: () => BotDefinition | undefined;
  getCurrentGeneration: () => number;
  tokenResolver: TokenResolver;
  subscriptionStatus: SubscriptionStatusReader;
  invokeClaudeCli?: typeof invokeClaudeCodeCliPrint;
}

export function createWorkerProviderAccess({
  definition,
  grant,
  generation,
  getCurrentDefinition,
  getCurrentGeneration,
  tokenResolver,
  subscriptionStatus,
  invokeClaudeCli,
}: WorkerProviderAccessOptions): NamedWorkerAccess {
  return {
    allowMutation: definition.permissions.allowMutation,
    assertCurrent: () => {
      const current = getCurrentDefinition();
      if (
        !current ||
        current.archivedAt ||
        current.updatedAt !== definition.updatedAt ||
        getCurrentGeneration() !== generation
      )
        throw new Error("The bot configuration changed. Reactivate it.");
    },
    handleProvider: async (request, signal, resolveWorkspace) => {
      if (
        request.operation === "codex.auth" &&
        grant.kind === "native" &&
        grant.provider === "openai-codex"
      ) {
        const token = await tokenResolver("openai-codex", grant.accountId);
        if (signal.aborted || !token)
          throw new Error("The selected Codex account is unavailable.");
        return { accessToken: token, accountId: codexAccountId(token) };
      }
      if (
        request.operation === "claude.invoke" &&
        grant.kind === "native" &&
        grant.provider === "anthropic-subscription"
      ) {
        await assertClaudeSubscriptionAvailable(
          grant.accountId,
          subscriptionStatus,
        );
        if (signal.aborted) throw new Error("Host request was cancelled.");
        const { invokeClaudeCodeCliPrint, resolveClaudeCliModel } =
          await import("@doolittle/plugin-claude-code");
        if (signal.aborted) throw new Error("Host request was cancelled.");
        const payload = request.payload;
        if (!payload || typeof payload !== "object" || Array.isArray(payload))
          throw new Error("Invalid Claude request.");
        const input = payload as Record<string, unknown>;
        if (
          typeof input.prompt !== "string" ||
          input.prompt.length > 250_000 ||
          typeof input.model !== "string" ||
          input.model !== resolveClaudeCliModel(definition.model.model) ||
          typeof input.sessionId !== "string" ||
          (input.systemPrompt !== undefined &&
            (typeof input.systemPrompt !== "string" ||
              input.systemPrompt.length > 100_000)) ||
          (input.effort !== undefined && typeof input.effort !== "string") ||
          (input.jsonSchema !== undefined &&
            (typeof input.jsonSchema !== "object" ||
              input.jsonSchema === null ||
              Array.isArray(input.jsonSchema)))
        ) {
          throw new Error("Invalid Claude request.");
        }
        const scope = await resolveWorkspace(input.sessionId);
        return (invokeClaudeCli ?? invokeClaudeCodeCliPrint)({
          prompt: input.prompt,
          model: input.model,
          systemPrompt: input.systemPrompt as string | undefined,
          effort: input.effort as string | undefined,
          jsonSchema: input.jsonSchema as Record<string, unknown> | undefined,
          cwd: scope.workspacePath,
          signal,
        });
      }
      throw new Error("The bot is not approved for this host operation.");
    },
  };
}
