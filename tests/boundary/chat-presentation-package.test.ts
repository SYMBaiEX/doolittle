import type { RunUpdateEvent } from "@doolittle/contracts/run";
import { describe, expect, it } from "vitest";
import {
  historicalRunReceipt,
  type PresentationSourceMessage,
  presentChatMessage,
} from "../../packages/chat-presentation/src";

function snapshot(fields?: Partial<RunUpdateEvent["run"]>) {
  return {
    runId: "run-shared",
    sessionId: "session-shared",
    roomId: "session-shared",
    source: "test",
    message: "",
    runDepth: "standard",
    configuredMaxIterations: 4,
    observedActionCount: 0,
    progressMode: "all",
    status: "complete",
    localMutations: [],
    pendingApprovals: 0,
    startedAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-11-20T10:00:42.000Z",
    endedAt: "2026-11-20T10:00:42.000Z",
    terminalReason: "completed",
    ...fields,
  } as RunUpdateEvent["run"];
}

describe("platform-neutral chat presentation package", () => {
  it("projects a source message without desktop attachment or message types", () => {
    const message: PresentationSourceMessage = {
      id: "user-shared",
      role: "user",
      content: "Inspect this",
      createdAt: "2026-11-20T10:00:00.000Z",
      attachments: [{ id: "attachment-shared" }],
    };

    const presentation = presentChatMessage(message);

    expect(presentation.legacyContent).toBe("Inspect this");
    expect(presentation.parts.map((part) => part.type)).toEqual([
      "text",
      "attachment",
    ]);
    expect(presentation.attachments).toEqual([{ id: "attachment-shared" }]);
  });

  it("builds receipts from contracts run updates rather than desktop routing types", () => {
    const terminal: RunUpdateEvent = {
      type: "completed",
      sessionId: "session-shared",
      run: snapshot(),
    };

    const receipt = historicalRunReceipt(terminal.run, [terminal]);

    expect(receipt?.latest).toEqual(terminal);
    expect(receipt?.events).toEqual([terminal]);
  });
});
