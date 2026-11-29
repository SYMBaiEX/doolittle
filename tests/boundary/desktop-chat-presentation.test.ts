import { describe, expect, it } from "vitest";
import {
  createChatPresentationProjector,
  presentChatMessage,
  presentChatMessages,
} from "../../apps/desktop/src/renderer/chat/chat-presentation";
import type {
  ChatPresentationMessage,
  DisplayMessage,
  RunReceipt,
} from "../../apps/desktop/src/renderer/chat/models";
import type { DesktopRunUpdate } from "../../apps/desktop/src/shared/contracts";

function message(fields?: Partial<DisplayMessage>): DisplayMessage {
  return {
    id: "assistant:run-a",
    runId: "run-a",
    role: "assistant",
    content: "Done.",
    createdAt: "2026-11-20T10:00:42.000Z",
    ...fields,
  };
}

function run(
  fields?: Partial<DesktopRunUpdate["run"]>,
): DesktopRunUpdate["run"] {
  return {
    runId: "run-a",
    sessionId: "session-a",
    roomId: "session-a",
    source: "desktop",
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
  } as DesktopRunUpdate["run"];
}

function update(
  type: DesktopRunUpdate["type"],
  runFields?: Partial<DesktopRunUpdate["run"]>,
  activity?: DesktopRunUpdate["activity"],
): DesktopRunUpdate {
  return {
    type,
    sessionId: "session-a",
    run: run(runFields),
    ...(activity ? { activity } : {}),
  };
}

function receipt(
  events: DesktopRunUpdate[],
  latest = events.at(-1),
): RunReceipt {
  if (!latest) throw new Error("receipt test fixture requires a latest update");
  return { latest, events };
}

function toolParts(presentation: ChatPresentationMessage) {
  return presentation.parts.filter(
    (part): part is Extract<typeof part, { type: "tool-invocation" }> =>
      part.type === "tool-invocation",
  );
}

function textPart(presentation: ChatPresentationMessage) {
  const part = presentation.parts.find((part) => part.type === "text");
  if (part?.type !== "text") throw new Error("presentation has no text part");
  return part;
}

function legacyWebSearchEvents(): string {
  const payload = {
    results: [
      {
        title: "Doolittle docs",
        url: "https://example.com/docs",
        excerpts: ["Doolittle documentation excerpt."],
        publish_date: "2026-11-01",
      },
    ],
  };
  return [
    JSON.stringify({
      type: "tool_call",
      messageId: "legacy-message",
      toolCall: {
        id: "search-1",
        name: "WEB_SEARCH",
        status: "completed",
        arguments: { query: "Doolittle" },
      },
    }),
    JSON.stringify({
      type: "tool_result",
      toolCallId: "search-1",
      result: payload,
    }),
  ].join("\n");
}

function runtimeShellReceipt(): RunReceipt {
  const started = update(
    "action-started",
    {
      status: "acting",
      activeAction: "SHELL",
      observedActionCount: 1,
      updatedAt: "2026-11-20T10:00:10.000Z",
      endedAt: undefined,
      terminalReason: undefined,
    },
    {
      id: "shell-1",
      action: "SHELL",
      phase: "running",
      command: "pnpm test",
      directory: "/repo",
    },
  );
  const completed = update(
    "action-completed",
    {
      status: "acting",
      activeAction: undefined,
      lastAction: "SHELL",
      observedActionCount: 1,
      updatedAt: "2026-11-20T10:00:12.000Z",
      endedAt: undefined,
      terminalReason: undefined,
    },
    {
      id: "shell-1",
      action: "SHELL",
      phase: "completed",
      command: "pnpm test",
      directory: "/repo",
      output: "42 tests passed",
      exitCode: 0,
      durationMs: 2_000,
    },
  );
  const terminal = update("completed", {
    status: "complete",
    observedActionCount: 1,
    updatedAt: "2026-11-20T10:00:13.000Z",
  });
  return receipt([started, completed, terminal], terminal);
}

function runtimeWebSearchReceipt(): RunReceipt {
  const started = update(
    "action-started",
    {
      status: "acting",
      activeAction: "WEB_SEARCH",
      observedActionCount: 1,
      updatedAt: "2026-11-20T10:00:10.000Z",
      endedAt: undefined,
      terminalReason: undefined,
    },
    {
      id: "search-runtime",
      action: "WEB_SEARCH",
      phase: "running",
    },
  );
  const completed = update(
    "action-completed",
    {
      status: "acting",
      activeAction: undefined,
      lastAction: "WEB_SEARCH",
      observedActionCount: 1,
      updatedAt: "2026-11-20T10:00:12.000Z",
      endedAt: undefined,
      terminalReason: undefined,
    },
    {
      id: "search-runtime",
      action: "WEB_SEARCH",
      phase: "completed",
      durationMs: 900,
      sources: [
        {
          title: "Runtime docs",
          url: "https://example.com/docs",
          excerpt: "Runtime documentation excerpt.",
          publishDate: "2026-11-01",
        },
        {
          title: "Runtime reference",
          url: "https://reference.example/guide",
        },
      ],
    },
  );
  const terminal = update("completed", {
    status: "complete",
    observedActionCount: 1,
    updatedAt: "2026-11-20T10:00:13.000Z",
  });
  return receipt([started, completed, terminal], terminal);
}

describe("chat presentation adapter", () => {
  it("keeps a plain user message compatible while exposing text and attachment parts", () => {
    const presentation = presentChatMessage(
      message({
        id: "user-1",
        role: "user",
        content: "Review this image",
        attachments: [
          {
            id: "attachment-1",
            name: "screen.png",
            kind: "image",
            mimeType: "image/png",
            sizeBytes: 1200,
            sha256: "abc",
          },
        ],
      }),
    );

    expect(presentation.status).toBe("complete");
    expect(presentation.legacyContent).toBe("Review this image");
    expect(textPart(presentation)).toMatchObject({
      id: "user-text",
      markdown: "Review this image",
    });
    expect(presentation.parts.map((part) => part.type)).toEqual([
      "text",
      "attachment",
    ]);
    expect(presentation.attachments).toHaveLength(1);
  });

  it("separates legacy embedded tool evidence without altering authoritative content", () => {
    const content = `Before.\n\n${legacyWebSearchEvents()}\n\nAfter.`;
    const presentation = presentChatMessage(message({ content }));

    // parseAgentMessage deliberately preserves authored Markdown whitespace;
    // removing two embedded event objects leaves their surrounding blank lines.
    expect(textPart(presentation).markdown).toBe("Before.\n\n\n\n\nAfter.");
    expect(textPart(presentation).markdown).not.toContain("tool_call");
    expect(presentation.legacyContent).toBe(content);

    const tools = toolParts(presentation);
    expect(tools).toHaveLength(1);
    expect(tools[0]?.invocation).toMatchObject({
      id: "search-1",
      action: "WEB_SEARCH",
      evidence: "embedded",
      status: "completed",
      target: "Doolittle",
    });
    expect(
      tools[0]?.invocation.outputBlocks.map((block) => block.type),
    ).toEqual(["json", "sources"]);
    expect(presentation.sources).toEqual([
      expect.objectContaining({
        title: "Doolittle docs",
        url: "https://example.com/docs",
        invocationId: "search-1",
      }),
    ]);
    expect(presentation.parts.some((part) => part.type === "citation")).toBe(
      false,
    );
  });

  it("uses structured runtime web-source evidence without inventing claim citations", () => {
    const presentation = presentChatMessage(
      message({ content: "Answer with sources." }),
      runtimeWebSearchReceipt(),
    );

    expect(presentation.sources).toEqual([
      expect.objectContaining({
        title: "Runtime docs",
        url: "https://example.com/docs",
        excerpt: "Runtime documentation excerpt.",
        publishDate: "2026-11-01",
        invocationId: "search-runtime",
      }),
      expect.objectContaining({
        title: "Runtime reference",
        url: "https://reference.example/guide",
        invocationId: "search-runtime",
      }),
    ]);
    const invocation = toolParts(presentation)[0]?.invocation;
    expect(invocation).toMatchObject({
      id: "search-runtime",
      action: "WEB_SEARCH",
      evidence: "runtime",
      status: "completed",
    });
    expect(invocation?.outputBlocks).toEqual([
      expect.objectContaining({
        type: "sources",
        sourceIds: [
          presentation.sources?.[0]?.id,
          presentation.sources?.[1]?.id,
        ],
      }),
    ]);
    expect(presentation.parts.some((part) => part.type === "citation")).toBe(
      false,
    );
  });

  it("projects structured shell output into console blocks without markdown guessing", () => {
    const content = JSON.stringify({
      type: "tool_result",
      toolCallId: "shell-legacy",
      toolCall: {
        id: "shell-legacy",
        name: "SHELL",
        arguments: { command: "pnpm test" },
      },
      result: {
        data: {
          commandResult: {
            command: "pnpm test",
            exitCode: 1,
            stdout: "1 test passed",
            stderr: "1 test failed",
            durationMs: 1200,
          },
        },
      },
    });

    const presentation = presentChatMessage(message({ content }));
    const invocation = toolParts(presentation)[0]?.invocation;

    expect(invocation).toMatchObject({
      action: "SHELL",
      command: "pnpm test",
      durationMs: 1200,
      exitCode: 1,
      status: "failed",
    });
    expect(invocation?.outputBlocks).toEqual([
      expect.objectContaining({
        type: "console",
        stream: "stdout",
        text: "1 test passed",
      }),
      expect.objectContaining({
        type: "console",
        stream: "stderr",
        text: "1 test failed",
      }),
    ]);
  });

  it("keeps authored markdown output distinct from the raw audit payload", () => {
    const resultPayload = {
      text: JSON.stringify({
        results: [
          { title: "Raw result", url: "https://example.com/raw", excerpts: [] },
        ],
      }),
      userFacingText:
        "### Web results\n\n[Raw result](https://example.com/raw)",
      results: [
        { title: "Raw result", url: "https://example.com/raw", excerpts: [] },
      ],
    };
    const content = [
      "Answer.",
      JSON.stringify({
        type: "tool_result",
        toolCallId: "search-raw",
        toolCall: { id: "search-raw", name: "WEB_SEARCH" },
        result: resultPayload,
      }),
    ].join("\n");

    const presentation = presentChatMessage(message({ content }));
    const invocation = toolParts(presentation)[0]?.invocation;

    expect(invocation?.outputBlocks.map((block) => block.type)).toEqual([
      "markdown",
      "sources",
    ]);
    expect(invocation?.output).toEqual(resultPayload);
  });

  it("prefers structured runtime activity over duplicated embedded legacy tools", () => {
    const content = `Before.\n\n${legacyWebSearchEvents()}\n\nAfter.`;
    const presentation = presentChatMessage(
      message({ content }),
      runtimeShellReceipt(),
    );

    const tools = toolParts(presentation);
    expect(tools).toHaveLength(1);
    expect(tools[0]?.invocation).toMatchObject({
      id: "shell-1",
      action: "SHELL",
      evidence: "runtime",
      status: "completed",
      command: "pnpm test",
      directory: "/repo",
      durationMs: 2_000,
      exitCode: 0,
      startedAt: "2026-11-20T10:00:10.000Z",
      updatedAt: "2026-11-20T10:00:12.000Z",
    });
    expect(tools[0]?.invocation.outputBlocks).toEqual([
      expect.objectContaining({ type: "text", text: "42 tests passed" }),
    ]);
    expect(presentation.sources).toBeUndefined();
  });

  it("preserves partial streaming text and marks only the active text part as streaming", () => {
    const presentation = presentChatMessage(
      message({ content: "Partial **answer", pending: true }),
    );

    expect(presentation.status).toBe("streaming");
    expect(textPart(presentation)).toMatchObject({
      id: "assistant-text",
      markdown: "Partial **answer",
      streaming: true,
    });
  });

  it("normalizes terminal receipt state without fabricating reasoning or artifacts", () => {
    const cancelled = presentChatMessage(
      message({ content: "Partial answer" }),
      receipt([update("cancelled", { status: "cancelled" })]),
    );
    expect(cancelled.status).toBe("stopped");
    expect(cancelled.parts.map((part) => part.type)).toEqual(["text"]);

    const waiting = presentChatMessage(
      message({ content: "Need approval", pending: true }),
      receipt([
        update("approvals", {
          status: "waiting",
          pendingApprovals: 1,
          endedAt: undefined,
          terminalReason: undefined,
        }),
      ]),
    );
    expect(waiting.status).toBe("waiting");

    const plain = presentChatMessage(message({ content: "Plain answer" }));
    expect(plain.parts.map((part) => part.type)).toEqual(["text"]);
    expect(plain.parts.map((part) => part.type)).not.toContain("reasoning");
    expect(plain.parts.map((part) => part.type)).not.toContain("artifact");
  });

  it("keeps useful failure text while moving duplicated failure detail to a notice", () => {
    const errorMessage = "Provider quota exhausted";
    const content = `Useful partial answer.\nSomething went wrong while I was working on that. ${errorMessage} Please try again, and I'll pick it back up.`;
    const presentation = presentChatMessage(
      message({ content, error: true }),
      receipt([
        update("error", {
          status: "error",
          errorMessage,
          terminalReason: "error",
        }),
      ]),
    );

    expect(presentation.status).toBe("error");
    expect(textPart(presentation).markdown).toBe("Useful partial answer.");
    expect(presentation.legacyContent).toBe(content);
    expect(
      presentation.parts.find((part) => part.id === "notice:message-error"),
    ).toMatchObject({ type: "notice", tone: "error", text: errorMessage });
  });

  it("joins receipts only to assistant rows even when the user row shares the run id", () => {
    const user = message({
      id: "user-1",
      role: "user",
      content: "Run tests",
    });
    const assistant = message({ content: "Tests passed." });
    const presentations = presentChatMessages([user, assistant], {
      "run-a": runtimeShellReceipt(),
    });

    expect(toolParts(presentations[0] as ChatPresentationMessage)).toEqual([]);
    expect(toolParts(presentations[1] as ChatPresentationMessage)).toHaveLength(
      1,
    );
    expect(presentations[1]?.runId).toBe("run-a");
  });

  it("reuses unchanged rows and reprojects only rows whose receipt evidence changed", () => {
    const user = message({ id: "user-1", role: "user", content: "Run tests" });
    const assistant = message({ content: "Tests passed." });
    const messages = [user, assistant];
    const projector = createChatPresentationProjector();

    const initial = projector(messages, {});
    expect(projector(messages, {})[0]).toBe(initial[0]);
    expect(projector(messages, {})[1]).toBe(initial[1]);

    const withReceipt = projector(messages, { "run-a": runtimeShellReceipt() });
    expect(withReceipt[0]).toBe(initial[0]);
    expect(withReceipt[1]).not.toBe(initial[1]);
  });

  it("surfaces replay gaps as notices without changing the legacy text", () => {
    const presentation = presentChatMessage(
      message({ content: "Recovered answer", replayGap: true }),
    );

    expect(presentation.parts[0]).toMatchObject({
      type: "notice",
      tone: "warning",
      text: "Some earlier response updates expired.",
    });
    expect(presentation.legacyContent).toBe("Recovered answer");
  });
});
