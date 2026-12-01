import type { AppContext } from "@doolittle/agent/runtime/bootstrap";
import type { RunUpdateEvent } from "@doolittle/contracts/run";
import { expect, it, vi } from "vitest";
import type { ResponseTranscriptEntry } from "../../apps/cli/src/cli/transcript-renderer/index";
import { createTuiTranscriptController } from "../../apps/cli/src/cli/tui-transcript/controller";

const renderHarness = vi.hoisted(() => ({ calls: [] as unknown[] }));

vi.mock("../../apps/cli/src/cli/tui-transcript/rendering", () => ({
  renderTranscriptPane: (input: unknown) => {
    renderHarness.calls.push(input);
  },
}));

function update(
  type: RunUpdateEvent["type"],
  phase: "running" | "completed",
  updatedAt: string,
): RunUpdateEvent {
  return {
    type,
    sessionId: "session",
    run: {
      runId: "run-tui",
      sessionId: "session",
      roomId: "session",
      source: "cli",
      message: "hello",
      runDepth: "standard",
      configuredMaxIterations: 4,
      observedActionCount: 1,
      progressMode: "all",
      status: "acting",
      activeAction: phase === "running" ? "WEB_SEARCH" : undefined,
      lastAction: phase === "completed" ? "WEB_SEARCH" : undefined,
      localMutations: [],
      pendingApprovals: 0,
      startedAt: "2026-11-20T10:00:00.000Z",
      updatedAt,
    } as RunUpdateEvent["run"],
    activity: {
      id: "search-1",
      action: "WEB_SEARCH",
      phase,
      durationMs: phase === "completed" ? 900 : undefined,
      sources:
        phase === "completed"
          ? [
              {
                title: "Doolittle docs",
                url: "https://example.com/docs",
                excerpt: "Documentation excerpt.",
              },
            ]
          : undefined,
    },
  };
}

function expectParts(entry: ResponseTranscriptEntry | undefined) {
  expect(entry?.runId).toBe("run-tui");
  expect(
    entry?.parts?.some(
      (part) =>
        part.type === "tool-invocation" &&
        part.invocation.id === "search-1" &&
        part.invocation.status === "completed",
    ),
  ).toBe(true);
  expect(entry?.sources).toEqual([
    expect.objectContaining({ url: "https://example.com/docs" }),
  ]);
}

it("retains structured evidence on live and completed TUI transcript entries", () => {
  renderHarness.calls.length = 0;
  const pane = {
    setContent: () => {},
    getScrollPerc: () => 100,
    setScrollPerc: () => {},
  };
  const controller = createTuiTranscriptController({
    context: {
      config: { agentName: "Doolittle" },
      services: { runController: { getActive: () => undefined } },
    } as unknown as AppContext,
    state: { activeSessionId: "session", notices: [] },
    responsePane: pane,
    transcriptExportPath: "/tmp/transcript.txt",
    appendActivity: () => {},
    pushNotice: () => {},
    scheduleRefreshPanels: () => {},
    truncate: (text, maxLength) => text.slice(0, maxLength),
    isBusy: () => true,
    canCopyToClipboard: false,
  });

  controller.setLiveResponse("Doolittle", "working", {
    kind: "assistant",
    pending: true,
  });
  controller.pushLiveRunEvent(
    update("action-started", "running", "2026-11-20T10:00:04.000Z"),
  );
  controller.pushLiveRunEvent(
    update("action-completed", "completed", "2026-11-20T10:00:07.000Z"),
  );

  expectParts(controller.getLiveResponse());

  controller.pushResponseEntry("Doolittle", "done", {
    kind: "assistant",
    tone: "agent",
    status: "completed",
    runId: "run-tui",
  });

  const lastRender = renderHarness.calls.at(-1) as {
    responseHistory: ResponseTranscriptEntry[];
  };
  expectParts(
    lastRender.responseHistory.find(
      (entry) => entry.kind === "assistant" && entry.body === "done",
    ),
  );
});
