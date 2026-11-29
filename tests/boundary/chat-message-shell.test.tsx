// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatMessage } from "../../apps/desktop/src/renderer/chat/ChatMessage";
import { presentChatMessage } from "../../apps/desktop/src/renderer/chat/chat-presentation";
import { MessageCopyButton } from "../../apps/desktop/src/renderer/chat/MessageActions";
import type {
  DisplayMessage,
  RunReceipt,
} from "../../apps/desktop/src/renderer/chat/models";
import type { DesktopRunUpdate } from "../../apps/desktop/src/shared/contracts";

const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  environment.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
});

function embeddedWebSearchEvents(): string {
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
      result: {
        results: [
          {
            title: "Doolittle docs",
            url: "https://example.com/docs",
            excerpts: ["Documentation excerpt."],
          },
        ],
      },
    }),
  ].join("\n");
}

function runtimeUpdate(
  type: DesktopRunUpdate["type"],
  fields: Partial<DesktopRunUpdate["run"]> = {},
  activity?: DesktopRunUpdate["activity"],
): DesktopRunUpdate {
  return {
    type,
    sessionId: "session-shell",
    ...(activity ? { activity } : {}),
    run: {
      runId: "run-shell",
      sessionId: "session-shell",
      roomId: "session-shell",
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
    } as DesktopRunUpdate["run"],
  };
}

function runtimeShellReceipt(): RunReceipt {
  const started = runtimeUpdate(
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
  const completed = runtimeUpdate(
    "action-completed",
    {
      status: "acting",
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
  const terminal = runtimeUpdate("completed", { observedActionCount: 1 });
  return { latest: terminal, events: [started, completed, terminal] };
}

function message(fields?: Partial<DisplayMessage>): DisplayMessage {
  return {
    id: "assistant:run-shell",
    runId: "run-shell",
    role: "assistant",
    content: "Answer text.",
    createdAt: "2026-11-20T10:00:42.000Z",
    ...fields,
  };
}

function draw(display: DisplayMessage) {
  const presentation = presentChatMessage(display);
  act(() => {
    root.render(
      <ChatMessage
        actions={<MessageCopyButton onCopy={vi.fn()} />}
        message={presentation}
      />,
    );
  });
  return presentation;
}

it("composes normalized parts in canonical order without exposing embedded event JSON", () => {
  const content = `Answer text.\n\n${embeddedWebSearchEvents()}`;
  draw(
    message({
      content,
      replayGap: true,
      error: true,
      attachments: [
        {
          id: "attachment-1",
          name: "notes.txt",
          kind: "document",
          mimeType: "text/plain",
          sizeBytes: 128,
          sha256: "a".repeat(64),
        },
      ],
    }),
  );

  const contentElement = host.querySelector<HTMLElement>(".chat-turn-content");
  if (!contentElement) throw new Error("Message content is missing.");
  const order = [...contentElement.children].map((element) => {
    if (element instanceof HTMLElement && element.dataset.partType) {
      return `${element.dataset.partType}:${element.dataset.partId}`;
    }
    if (element.classList.contains("chat-source-tray")) return "source-tray";
    if (element.classList.contains("chat-activity")) return "evidence";
    if (element.classList.contains("chat-message-attachments"))
      return "attachments";
    return element.tagName.toLowerCase();
  });

  expect(order.slice(0, 6)).toEqual([
    "notice:notice:replay-gap",
    "text:assistant-text",
    "source-tray",
    "evidence",
    "notice:notice:message-error",
    "attachments",
  ]);
  expect(contentElement.textContent).toContain("Answer text.");
  expect(contentElement.textContent).not.toContain('"type":"tool_call"');
  expect(contentElement.textContent).not.toContain("tool_result");
  expect(
    host.querySelectorAll('ul[aria-label="Message attachments"]'),
  ).toHaveLength(1);
  expect(host.textContent).toContain("notes.txt");
  expect(
    host.querySelector<HTMLButtonElement>('button[aria-label="Copy message"]')
      ?.textContent,
  ).toContain("Copy");
});

it("renders typed legacy evidence through the normalized invocation shell", () => {
  draw(message({ content: `Answer text.\n\n${embeddedWebSearchEvents()}` }));

  const disclosure = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Tool activity"]',
  );
  if (!disclosure) throw new Error("Tool evidence disclosure is missing.");
  act(() => disclosure.click());
  const row = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Show Web search details"]',
  );
  if (!row) throw new Error("Normalized tool row is missing.");
  act(() => row.click());

  expect(host.textContent).toContain("JSON");
  expect(host.textContent).toContain("Doolittle docs");
  expect(host.textContent).toContain("example.com");
  expect(host.textContent).not.toContain("tool_call");
});

it("exposes turn-level web sources in a disclosure without inventing inline citations", () => {
  draw(message({ content: `Answer text.\n\n${embeddedWebSearchEvents()}` }));

  const trigger = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Show 1 source from web search evidence"]',
  );
  if (!trigger) throw new Error("Source tray disclosure is missing.");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(
    host.querySelector(".chat-source-tray-panel")?.hasAttribute("hidden"),
  ).toBe(true);
  expect(host.querySelector(".chat-source-tray a")).toBeNull();

  act(() => trigger.click());

  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  const link = host.querySelector<HTMLAnchorElement>(
    ".chat-source-tray-panel a",
  );
  expect(link?.href).toBe("https://example.com/docs");
  expect(link?.textContent).toContain("Doolittle docs");
  expect(link?.textContent).toContain("example.com");
  expect(host.querySelector(".chat-source-tray-panel")?.textContent).toContain(
    "Documentation excerpt.",
  );
  expect(host.querySelector("[data-citation]")).toBeNull();
});

it("uses normalized runtime evidence for a settled tool-only run without a duplicate receipt", () => {
  const receipt = runtimeShellReceipt();
  const display = message({ content: "Tests passed." });
  act(() => {
    root.render(
      <ChatMessage
        actions={null}
        message={presentChatMessage(display, receipt)}
        receipt={receipt}
      />,
    );
  });

  expect(host.querySelector('section[aria-label="Run receipt"]')).toBeNull();
  const disclosure = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Tool activity"]',
  );
  if (!disclosure) throw new Error("Runtime evidence disclosure is missing.");
  act(() => disclosure.click());
  act(() => {
    host
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Show Shell command details"]',
      )
      ?.click();
  });
  expect(host.textContent).toContain("pnpm test");
  expect(host.textContent).toContain("42 tests passed");
});

it("keeps useful failure text while the receipt-aware cleanup appears only as an error notice", () => {
  const content =
    "Useful partial answer.\nSomething went wrong while I was working on that. Please try again, and I'll pick it back up.";
  const presentation = draw(message({ content, error: true }));
  const text = host.querySelector<HTMLElement>(
    '[data-part-id="assistant-text"]',
  );
  const error = host.querySelector<HTMLElement>(
    '[data-part-id="notice:message-error"]',
  );

  expect(presentation.legacyContent).toBe(content);
  expect(text?.textContent).toBe("Useful partial answer.");
  expect(text?.textContent).not.toContain("Something went wrong");
  expect(error?.textContent).toContain("Response could not be completed.");
});
