import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { BackendManager } from "../../apps/desktop/src/main/backend";
import { handleBotApiRequest } from "../../apps/desktop/src/main/bot-api";
import { BotConversationLedger } from "../../apps/desktop/src/main/bot-conversation-ledger";
import { BotProcessRegistry } from "../../apps/desktop/src/main/bot-process-registry";
import { assertBotSessionRequest } from "../../apps/desktop/src/main/bot-session-routing";
import { NativeUiBackend } from "../../apps/desktop/src/main/ui-host-integration";
import {
  loadStoredChatMessages,
  saveStoredChatMessages,
} from "../../apps/desktop/src/renderer/chat/transcript-cache";
import { projectChatSessions } from "../../apps/desktop/src/renderer/chat/useChatConversationState";
import {
  mergeConfirmedConversationScope,
  mergePublishedSessionSummary,
} from "../../apps/desktop/src/renderer/use-runtime-workspace-data";
import type { AgentTransportRequest } from "../../apps/desktop/src/shared/contracts";

const directories: string[] = [];
afterEach(() => {
  for (const dir of directories.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixture(runtimeFetch?: typeof fetch) {
  const dir = mkdtempSync(resolve(tmpdir(), "doolittle-draft-lifecycle-"));
  directories.push(dir);
  const backend = {
    getState: () => ({
      phase: "ready",
      url: "http://127.0.0.1:9",
      agentId: "4f3b6f70-a4fb-4f35-b9ae-6a96cb6ce70d",
    }),
    getWorkspaceDirectory: () => dir,
    start: async () => ({ phase: "ready" }),
    stop: async () => undefined,
  } as unknown as BackendManager;
  const registry = new BotProcessRegistry(
    { executable: "nub", args: [], repoRoot: dir },
    dir,
    backend,
    dir,
    { runtimeFetch },
  );
  const bot = registry.create({
    name: "Draft owner",
    persona: "Keep draft ownership private.",
    model: { provider: "offline", model: "offline" },
  });
  return { dir, registry, bot };
}

function messagesRequest(sessionId: string): AgentTransportRequest {
  return {
    requestId: randomUUID(),
    path: `/sessions/messages?sessionId=${encodeURIComponent(sessionId)}`,
    method: "GET",
    headers: {},
  };
}

it("keeps an unsent confirmed draft out of durable inventory while navigation stays error-free", async () => {
  const runtimeLookup = vi.fn(async () => {
    throw new Error("runtime lookup must not be needed");
  });
  const { dir, registry } = fixture(runtimeLookup as unknown as typeof fetch);
  const lead = registry.get();
  const sessionId = `desktop:${randomUUID()}`;

  const response = await handleBotApiRequest(registry, {
    requestId: randomUUID(),
    path: `/bots/${encodeURIComponent(lead.id)}/conversations`,
    method: "POST",
    headers: {},
    body: JSON.stringify({ sessionId }),
  });
  const payload = response?.body
    ? (JSON.parse(response.body) as {
        conversation?: { workspacePath?: string; sessionId?: string };
      })
    : {};

  expect(response?.status).toBe(201);
  expect(payload.conversation?.sessionId).toBe(sessionId);
  expect(payload.conversation?.workspacePath).toBeTruthy();
  expect(registry.conversations.isProvisional(sessionId)).toBe(true);
  expect(registry.listConversations(lead.id)).toEqual([]);
  expect(new BotConversationLedger(dir).get(sessionId)).toBeNull();

  const ui = new NativeUiBackend({
    registry,
    currentWorkspace: () => dir,
    pickAttachments: async () => [],
    commitAttachments: () => undefined,
    openSurface: () => undefined,
    presentApproval: async () => undefined,
  });
  const uiTarget = await ui.createConversation(lead.id);
  expect(registry.conversations.isProvisional(uiTarget.sessionId)).toBe(true);
  expect(registry.listConversations(lead.id)).toEqual([]);
  expect(new BotConversationLedger(dir).get(uiTarget.sessionId)).toBeNull();

  await expect(
    assertBotSessionRequest(registry, messagesRequest(sessionId), lead.id),
  ).resolves.toBeUndefined();
  expect(runtimeLookup).not.toHaveBeenCalled();
});

it("promotes a provisional conversation and persists it at the first sent run", () => {
  const { dir, registry, bot } = fixture();
  const sessionId = `desktop:${randomUUID()}`;
  const runId = randomUUID();
  registry.bindProvisionalConversationWorkspace(bot.id, sessionId);

  registry.bindRun(bot.id, sessionId, runId);

  expect(registry.conversations.isProvisional(sessionId)).toBe(false);
  expect(
    registry.listConversations(bot.id).map((row) => row.sessionId),
  ).toEqual([sessionId]);
  const restarted = new BotConversationLedger(dir);
  expect(restarted.get(sessionId)).toMatchObject({ botId: bot.id, sessionId });
  expect(restarted.getRun(runId)).toMatchObject({ botId: bot.id, sessionId });
});

it("does not project or persist empty composer placeholders as session history", () => {
  const sessionId = `desktop:${randomUUID()}`;
  const createdAt = "2026-01-01T00:00:00.000Z";
  expect(
    mergeConfirmedConversationScope([], {
      sessionId,
      botId: "bot",
      workspacePath: "/workspace",
      createdAt,
      updatedAt: createdAt,
    }),
  ).toBeNull();
  expect(
    mergePublishedSessionSummary([], {
      sessionId,
      botId: "bot",
      workspacePath: "/workspace",
      title: "sent",
      messageCount: 1,
      participants: ["user"],
      preview: ["sent"],
    })?.map((row) => row.sessionId),
  ).toEqual([sessionId]);
  expect(
    projectChatSessions({
      messages: { [sessionId]: [] },
      pinnedSessions: {},
      remoteSessions: [],
    }),
  ).toEqual([]);

  let value = "";
  const storage = {
    getItem: () => value,
    setItem: (_key: string, serialized: string) => {
      value = serialized;
    },
  };
  expect(saveStoredChatMessages(storage, { [sessionId]: [] })).toBe(true);
  expect(loadStoredChatMessages(storage)).toEqual({});

  expect(
    projectChatSessions({
      messages: {
        [sessionId]: [
          { id: "message", role: "user", content: "sent", createdAt },
        ],
      },
      pinnedSessions: {},
      remoteSessions: [],
    }).map((row) => row.sessionId),
  ).toEqual([sessionId]);
});

it("retires a pre-upgrade empty conversation only after canonical zero-message proof", async () => {
  const dir = mkdtempSync(resolve(tmpdir(), "doolittle-draft-migration-"));
  directories.push(dir);
  const emptyId = `desktop:${randomUUID()}`;
  const occupiedId = `desktop:${randomUUID()}`;
  const leadId = "9f21e797-127f-0eba-b547-92f9b113fb1e";
  const seed = new BotConversationLedger(dir);
  seed.bind(leadId, emptyId);
  seed.bind(leadId, occupiedId);

  const runtimeFetch = vi.fn(async (input: RequestInfo | URL) => {
    const sessionId = new URL(String(input)).searchParams.get("sessionId");
    return new Response(
      JSON.stringify({
        summary: {
          sessionId,
          messageCount: sessionId === occupiedId ? 2 : 0,
          participants: sessionId === occupiedId ? ["user"] : [],
          preview: [],
        },
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;
  const seeded = new BotConversationLedger(dir);
  expect(seeded.get(emptyId)).not.toBeNull();
  expect(seeded.get(occupiedId)).not.toBeNull();

  // Rebuild the registry against the seeded directory so both rows are legacy
  // migration candidates rather than newly created ownership records.
  const backend = {
    getState: () => ({ phase: "ready", url: "http://runtime.test" }),
    getWorkspaceDirectory: () => dir,
    start: async () => ({ phase: "ready" }),
    stop: async () => undefined,
  } as unknown as BackendManager;
  const migrated = new BotProcessRegistry(
    { executable: "nub", args: [], repoRoot: dir },
    dir,
    backend,
    dir,
    { runtimeFetch },
  );
  await migrated.pruneVerifiedEmptyLegacyConversations();

  const reloaded = new BotConversationLedger(dir);
  expect(reloaded.get(emptyId)).toBeNull();
  expect(reloaded.get(occupiedId)).toMatchObject({ sessionId: occupiedId });
});
