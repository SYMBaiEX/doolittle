import type { AppContext } from "@doolittle/agent/runtime/bootstrap";
import { handleAgentTurn } from "@doolittle/agent/runtime/chat";
import type { RunUpdateEvent } from "@doolittle/contracts/run";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeCliInput } from "../../apps/cli/src/cli/execution/dispatch";
import { runCliPromptWithEvents } from "../../apps/cli/src/cli/execution/prompt-runner";
import { processPlainCliLine } from "../../apps/cli/src/cli/plain-loop/process-line";
import type { ResponseTranscriptEntry } from "../../apps/cli/src/cli/transcript-renderer/index";
import type { CliTurnEvent } from "../../apps/cli/src/cli/turn-events";

vi.mock("@doolittle/agent/runtime/chat", () => ({
  handleAgentTurn: vi.fn(),
}));

function snapshot(
  runId: string,
  sessionId: string,
  fields?: Partial<RunUpdateEvent["run"]>,
): RunUpdateEvent["run"] {
  return {
    runId,
    sessionId,
    roomId: sessionId,
    source: "cli",
    message: "hello",
    runDepth: "standard",
    configuredMaxIterations: 4,
    observedActionCount: 0,
    progressMode: "all",
    status: "complete",
    localMutations: [],
    pendingApprovals: 0,
    startedAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-11-20T10:00:10.000Z",
    endedAt: "2026-11-20T10:00:10.000Z",
    terminalReason: "completed",
    ...fields,
  } as RunUpdateEvent["run"];
}

function update(
  type: RunUpdateEvent["type"],
  runId: string,
  sessionId: string,
  fields?: Partial<RunUpdateEvent["run"]>,
  activity?: RunUpdateEvent["activity"],
): RunUpdateEvent {
  return {
    type,
    sessionId,
    run: snapshot(runId, sessionId, fields),
    ...(activity ? { activity } : {}),
  };
}

function scriptedEvents(runId: string, sessionId: string): RunUpdateEvent[] {
  return [
    update(
      "action-started",
      runId,
      sessionId,
      {
        status: "acting",
        activeAction: "WEB_SEARCH",
        observedActionCount: 1,
        updatedAt: "2026-11-20T10:00:04.000Z",
        endedAt: undefined,
        terminalReason: undefined,
      },
      { id: "search-1", action: "WEB_SEARCH", phase: "running" },
    ),
    update(
      "action-completed",
      runId,
      sessionId,
      {
        status: "acting",
        lastAction: "WEB_SEARCH",
        observedActionCount: 1,
        updatedAt: "2026-11-20T10:00:07.000Z",
        endedAt: undefined,
        terminalReason: undefined,
      },
      {
        id: "search-1",
        action: "WEB_SEARCH",
        phase: "completed",
        durationMs: 900,
        sources: [
          {
            title: "Doolittle docs",
            url: "https://example.com/docs",
            excerpt: "Documentation excerpt.",
          },
        ],
      },
    ),
    update("completed", runId, sessionId, {
      observedActionCount: 1,
      updatedAt: "2026-11-20T10:00:08.000Z",
    }),
  ];
}

function harness(sessionId = "session") {
  const listeners = new Set<(event: RunUpdateEvent) => void>();
  let receipt: unknown;
  const context = {
    config: {
      agentName: "Doolittle",
      workspaceDir: "/workspace",
      dataDir: "/tmp/doolittle-test",
    },
    services: {
      runController: {
        onUpdate(listener: (event: RunUpdateEvent) => void) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        getByRoomId: () => receipt,
      },
    },
  } as unknown as AppContext;
  return {
    context,
    emit(event: RunUpdateEvent) {
      for (const listener of [...listeners]) listener(event);
    },
    completeReceipt(runId: string) {
      receipt = {
        runId,
        sessionId,
        source: "cli",
        status: "complete",
      };
    },
  };
}

function arrangeScriptedTurn(testHarness: ReturnType<typeof harness>) {
  vi.mocked(handleAgentTurn).mockImplementation(async (input) => {
    const runId = input.runId ?? "missing-run";
    for (const event of scriptedEvents(runId, input.roomId ?? "session")) {
      testHarness.emit(event);
    }
    testHarness.completeReceipt(runId);
    return "done";
  });
}

beforeEach(() => {
  vi.mocked(handleAgentTurn).mockReset();
});

describe("CLI structured run evidence", () => {
  it("generates, passes, and returns the durable run identity", async () => {
    const testHarness = harness();
    arrangeScriptedTurn(testHarness);

    const result = await executeCliInput("hello", testHarness.context, {
      activeSessionId: "session",
      notices: [],
    });

    expect(result.text).toBe("done");
    expect(result.runId).toEqual(expect.any(String));
    expect(vi.mocked(handleAgentTurn).mock.calls[0]?.[0].runId).toBe(
      result.runId,
    );
    expect(result.status).toBe("completed");
  });

  it("does not fabricate run identity or evidence for local command results", async () => {
    const testHarness = harness();

    const result = await executeCliInput("/help", testHarness.context, {
      activeSessionId: "session",
      notices: [],
    });

    expect(result.runId).toBeUndefined();
    expect(vi.mocked(handleAgentTurn)).not.toHaveBeenCalled();
  });

  it("retains parts and sources on plain transcript entries while body remains authoritative", async () => {
    const testHarness = harness();
    arrangeScriptedTurn(testHarness);
    const responseHistory: ResponseTranscriptEntry[] = [];

    await processPlainCliLine({
      context: testHarness.context,
      state: { activeSessionId: "session", notices: [] },
      interactiveShell: false,
      line: "hello",
      responseHistory,
      executionState: {
        activeTurnAbortController: null,
        turnCancellationPending: false,
      },
      pushPlainEntry: (entry) => {
        responseHistory.push(entry);
      },
      persistTranscript: () => {},
      nowStamp: () => "now",
      getElapsed: () => "1s",
    });

    const assistant = responseHistory.find(
      (entry) => entry.kind === "assistant" && entry.body === "done",
    );
    expect(assistant?.runId).toEqual(expect.any(String));
    expect(assistant?.body).toBe("done");
    expect(
      assistant?.parts?.some(
        (part) =>
          part.type === "tool-invocation" &&
          part.invocation.id === "search-1" &&
          part.invocation.status === "completed",
      ),
    ).toBe(true);
    expect(assistant?.sources).toEqual([
      expect.objectContaining({
        title: "Doolittle docs",
        url: "https://example.com/docs",
      }),
    ]);
  });

  it("carries structured evidence through prompt-runner run, result, and completion events", async () => {
    const testHarness = harness();
    arrangeScriptedTurn(testHarness);
    const events: CliTurnEvent[] = [];

    const { result } = await runCliPromptWithEvents(
      testHarness.context,
      "hello",
      {
        onEvent: (event) => {
          events.push(event);
        },
      },
    );

    expect(result.runId).toEqual(expect.any(String));
    const runFrame = events.find(
      (event) =>
        event.type === "run" && event.runEventType === "action-completed",
    );
    expect(runFrame).toMatchObject({
      runId: result.runId,
      runEvent: {
        activity: expect.objectContaining({ id: "search-1" }),
      },
    });
    const resultFrame = events.find((event) => event.type === "result");
    expect(resultFrame).toMatchObject({
      runId: result.runId,
      text: "done",
    });
    expect(
      resultFrame?.type === "result" &&
        resultFrame.parts?.some(
          (part) =>
            part.type === "tool-invocation" &&
            part.invocation.id === "search-1",
        ),
    ).toBe(true);
    expect(
      resultFrame?.type === "result" ? resultFrame.sources : undefined,
    ).toEqual([expect.objectContaining({ url: "https://example.com/docs" })]);
    expect(events.find((event) => event.type === "completed")).toMatchObject({
      status: "completed",
      runId: result.runId,
    });
  });
});
