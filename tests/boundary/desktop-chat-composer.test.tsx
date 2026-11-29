// @vitest-environment jsdom

import { act, createRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  ChatComposer,
  type ChatComposerProps,
} from "../../apps/desktop/src/renderer/chat/ChatComposer";
import {
  RUN_RECEIPTS_STATE_KEY,
  type RunReceiptStore,
} from "../../apps/desktop/src/renderer/chat/models";
import {
  ChatWorkspaceProvider,
  useWorkspaceState,
} from "../../apps/desktop/src/renderer/session-workspace/chat-workspace-store";
import type {
  DesktopRunUpdate,
  ManagedAttachmentDescriptor,
} from "../../apps/desktop/src/shared/contracts";

interface ReceiptHarnessApi {
  write?: (receipts: RunReceiptStore) => void;
}

function LiveReceiptHarness({
  composerProps,
  harnessApi,
}: {
  composerProps: ChatComposerProps;
  harnessApi: ReceiptHarnessApi;
}) {
  const [, setReceipts] = useWorkspaceState<RunReceiptStore>(
    RUN_RECEIPTS_STATE_KEY,
    {},
  );
  useEffect(() => {
    harnessApi.write = (receipts) => setReceipts(receipts);
    return () => {
      harnessApi.write = undefined;
    };
  }, [harnessApi, setReceipts]);
  return <ChatComposer {...composerProps} />;
}

function composer() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const composerRef = createRef<HTMLTextAreaElement>();
  const onSubmit = vi.fn<ChatComposerProps["onSubmit"]>((event) => {
    event?.preventDefault();
  });
  const onCancelRequest = vi.fn();
  const defaults = {
    approvalBotId: "",
    approvalsVisible: false,
    backend: { phase: "ready", message: "Ready" },
    runtime: null,
    refreshRuntime: vi.fn(),
    onOpenModelsPage: vi.fn(),
    onOpenProvidersPage: vi.fn(),
    activeRequest: null,
    onCancelRequest,
    canSubmit: true,
    canQueue: false,
    draft: "Inspect the working tree",
    setDraft: vi.fn(),
    onSubmit,
    composerRef,
    queueRef: createRef<HTMLDivElement>(),
    queuedMessages: [],
    queueDispatchingId: null,
    queuePaused: false,
    resumeQueuedMessages: vi.fn(),
    setQueueAnnouncement: vi.fn(),
    clearQueuedMessages: vi.fn(),
    removeQueuedMessage: vi.fn(),
    attachedFiles: [],
    attachmentImporting: false,
    attachmentNotice: "",
    chatContextCapsule: null,
    removeChatContext: vi.fn(),
    attachmentTotalBytes: 0,
    removeContextFile: vi.fn(),
    composerValidationError: "",
    memoryMatches: { query: "", matches: [], status: "idle" },
    commandSuggestions: [],
    commandMenuDismissed: false,
    commandSelection: 0,
    setCommandSelection: vi.fn(),
    setCommandMenuDismissed: vi.fn(),
    selectCommandSuggestion: vi.fn(),
    commandCatalog: { commands: [], error: "" },
    pickContextFiles: vi.fn(),
    importContextFiles: vi.fn(),
    importAndTranscribeRecording: async () => ({ transcriptText: "" }),
    insertDictationTranscript: vi.fn(),
    selectedContextPercent: 0,
    selectedContextTone: "neutral",
    usageLoading: "",
    selectedId: "chat-1",
    modelRouteLabel: "Local offline",
    workspacePath: "",
    runningTasks: 0,
  } satisfies ChatComposerProps;
  return {
    onSubmit,
    onCancelRequest,
    defaults,
    render(overrides: Partial<ChatComposerProps> = {}) {
      act(() => root.render(<ChatComposer {...defaults} {...overrides} />));
    },
    renderElement(element: Parameters<typeof root.render>[0]) {
      act(() => root.render(element));
    },
    button(label: string) {
      return container.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      );
    },
    query<T extends Element>(selector: string) {
      return container.querySelector<T>(selector);
    },
    key(key: string, init?: KeyboardEventInit) {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      act(() => composerRef.current?.dispatchEvent(event));
      return event.defaultPrevented;
    },
    dispose() {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("leaves IME confirmation and multiline input to the text field", () => {
  const view = composer();
  try {
    view.render();
    expect(view.button("Send message")?.disabled).toBe(false);
    expect(view.key("Enter", { isComposing: true })).toBe(false);
    expect(view.key("Enter", { shiftKey: true })).toBe(false);
    expect(view.onSubmit).not.toHaveBeenCalled();
    expect(view.key("Enter")).toBe(true);
    expect(view.onSubmit).toHaveBeenCalledOnce();
  } finally {
    view.dispose();
  }
});

it("routes pasted and dropped files to managed attachment import", () => {
  const view = composer();
  const importContextFiles = vi.fn();
  try {
    view.render({ importContextFiles });
    const input = view.query<HTMLTextAreaElement>("textarea");
    if (!input) throw new Error("Composer input did not mount.");
    const file = new File(["attachment text"], "notes.txt", {
      type: "text/plain",
    });

    const textPasteEvent = new Event("paste", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(textPasteEvent, "clipboardData", {
      value: { files: [], getData: () => "plain text" },
    });
    act(() => input.dispatchEvent(textPasteEvent));
    expect(textPasteEvent.defaultPrevented).toBe(false);
    expect(importContextFiles).not.toHaveBeenCalled();

    const pasteEvent = new Event("paste", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { files: [file] },
    });
    act(() => input.dispatchEvent(pasteEvent));
    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(importContextFiles).toHaveBeenNthCalledWith(1, [file]);

    const dragEvent = new Event("dragover", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(dragEvent, "dataTransfer", {
      value: { types: ["Files"], files: [], dropEffect: "none" },
    });
    act(() => input.dispatchEvent(dragEvent));
    expect(dragEvent.defaultPrevented).toBe(true);
    expect(
      view.query<HTMLElement>(".chat-composer-drop-status")?.textContent,
    ).toBe("Drop files to attach them");

    const dropEvent = new Event("drop", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { types: ["Files"], files: [file], dropEffect: "copy" },
    });
    act(() => input.dispatchEvent(dropEvent));
    expect(dropEvent.defaultPrevented).toBe(true);
    expect(importContextFiles).toHaveBeenNthCalledWith(2, [file]);
    expect(view.query<HTMLElement>(".chat-composer-drop-status")).toBeNull();
  } finally {
    view.dispose();
  }
});

it("keeps queue submission separate from stopping the active run", () => {
  const view = composer();
  try {
    view.render({ activeRequest: "run-1", canSubmit: false, canQueue: true });
    expect(view.button("Send message")).toBeNull();
    expect(view.button("Queue message")?.type).toBe("submit");
    expect(view.button("Queue message")?.disabled).toBe(false);
    expect(view.button("Stop response")?.type).toBe("button");
    expect(view.query<HTMLElement>(".chat-send-behavior")?.textContent).toBe(
      "Enter queues behind the current response.",
    );
    expect(
      view.query<HTMLElement>("#chat-composer-hint-chat-1")?.textContent,
    ).toBe(
      "Enter to queue. Escape to stop. Shift Enter for a new line. Paste or drop files to attach them.",
    );
    expect(view.key("Enter")).toBe(true);
    expect(view.onSubmit).toHaveBeenCalledOnce();
    expect(view.key("Escape")).toBe(true);
    expect(view.onCancelRequest).toHaveBeenCalledExactlyOnceWith("run-1");

    view.render({
      activeRequest: "run-1",
      cancellingRequest: "run-1",
      canQueue: true,
    });
    expect(view.button("Queue message")).toBeNull();
    expect(view.query<HTMLElement>(".chat-send-behavior")?.textContent).toBe(
      "Stopping the current response; queueing is paused.",
    );
    expect(view.button("Stopping response")?.disabled).toBe(true);
    expect(view.key("Escape")).toBe(false);
    expect(view.onCancelRequest).toHaveBeenCalledOnce();
  } finally {
    view.dispose();
  }
});

it("presents steer as an honest offer with queue fallback, never a promise", () => {
  const view = composer();
  try {
    view.render({
      activeRequest: "run-1",
      canSubmit: false,
      canQueue: true,
      steerOffer: true,
    });
    expect(view.button("Steer or queue message")?.type).toBe("submit");
    expect(view.button("Steer or queue message")?.disabled).toBe(false);
    expect(view.query<HTMLElement>(".chat-send-behavior")?.textContent).toBe(
      "Enter offers to steer this run. If steering is unavailable, the message queues.",
    );
    expect(
      view.query<HTMLElement>("#chat-composer-hint-chat-1")?.textContent,
    ).toBe(
      "Enter to offer steering. Escape to stop. Shift Enter for a new line. Paste or drop files to attach them.",
    );
    expect(view.key("Enter")).toBe(true);
    expect(view.onSubmit).toHaveBeenCalledOnce();

    view.render({
      activeRequest: "run-1",
      canSubmit: false,
      canQueue: false,
      steerOffer: true,
    });
    expect(view.button("Steer message")?.disabled).toBe(false);
    expect(view.query<HTMLElement>(".chat-send-behavior")?.textContent).toBe(
      "Enter offers to steer this run. If steering is unavailable, the draft stays here.",
    );
    expect(view.key("Enter")).toBe(true);
    expect(view.onSubmit).toHaveBeenCalledTimes(2);

    view.render({
      activeRequest: "run-1",
      canSubmit: false,
      canQueue: true,
      steerOffer: true,
      steerPending: true,
    });
    expect(view.button("Steer or queue message")?.disabled).toBe(true);
    expect(view.query<HTMLElement>(".chat-send-behavior")?.textContent).toBe(
      "Offering the message to the active run…",
    );
    expect(view.key("Enter")).toBe(true);
    expect(view.onSubmit).toHaveBeenCalledTimes(2);
  } finally {
    view.dispose();
  }
});

it("shows a disabled queue control when an active-run draft cannot queue", () => {
  const view = composer();
  try {
    view.render({ activeRequest: "run-1", canQueue: false });
    expect(view.button("Queue message")?.disabled).toBe(true);
    expect(
      view.button("Queue message")?.getAttribute("aria-keyshortcuts"),
    ).toBe(null);
    expect(view.query<HTMLElement>(".chat-send-behavior")?.textContent).toBe(
      "Queueing is unavailable for this draft.",
    );
    expect(
      view.query<HTMLElement>("#chat-composer-hint-chat-1")?.textContent,
    ).toBe(
      "Queueing is unavailable for this draft. Escape to stop. Shift Enter for a new line. Paste or drop files to attach them.",
    );
    expect(view.key("Enter")).toBe(true);
    expect(view.onSubmit).not.toHaveBeenCalled();

    view.render({ activeRequest: "run-1", canQueue: false, draft: "" });
    expect(view.button("Queue message")).toBeNull();
    expect(view.query<HTMLElement>(".chat-send-behavior")).toBeNull();
  } finally {
    view.dispose();
  }
});

it("narrates live run activity from receipt events without fabricating details", () => {
  const view = composer();
  const harnessApi: {
    write?: (receipts: RunReceiptStore) => void;
  } = {};
  const startedAt = new Date(Date.now() - 4_000).toISOString();
  const update = (
    type: DesktopRunUpdate["type"],
    runFields: Partial<DesktopRunUpdate["run"]>,
    activity?: DesktopRunUpdate["activity"],
  ): DesktopRunUpdate => ({
    type,
    sessionId: "chat-1",
    ...(activity ? { activity } : {}),
    run: {
      runId: "run-1",
      sessionId: "chat-1",
      roomId: "chat-1",
      source: "desktop",
      message: "",
      runDepth: "standard",
      configuredMaxIterations: 4,
      observedActionCount: 0,
      progressMode: "all",
      status: "thinking",
      localMutations: [],
      pendingApprovals: 0,
      startedAt,
      updatedAt: new Date().toISOString(),
      ...runFields,
    },
  });
  try {
    view.renderElement(
      <ChatWorkspaceProvider>
        <LiveReceiptHarness
          composerProps={{ ...view.defaults, activeRequest: "run-1" }}
          harnessApi={harnessApi}
        />
      </ChatWorkspaceProvider>,
    );
    const label = () =>
      view.query<HTMLElement>(".chat-status-badge")?.textContent;
    expect(label()).toBe("Doolittle working");
    if (!harnessApi.write) throw new Error("Receipt harness did not mount.");
    const publish = (event: DesktopRunUpdate) => {
      act(() =>
        harnessApi.write?.({
          "run-1": { latest: event, events: [event] },
        }),
      );
    };

    publish(
      update(
        "action-started",
        {
          status: "acting",
          activeAction: "TERMINAL_SHELL",
          lastAction: "TERMINAL_SHELL",
          observedActionCount: 1,
        },
        {
          action: "TERMINAL_SHELL",
          phase: "running",
          command: "nub run test:scope",
        },
      ),
    );
    expect(label()).toBe("Running shell command");
    expect(
      view.query<HTMLElement>(".chat-live-activity-detail")?.textContent,
    ).toBe("nub run test:scope");
    expect(
      view.query<HTMLElement>(".chat-live-activity-elapsed")?.textContent,
    ).toMatch(/^\d/u);

    publish(update("thinking", { status: "thinking" }));
    expect(label()).toBe("Thinking");
    expect(view.query<HTMLElement>(".chat-live-activity-detail")).toBeNull();

    publish(update("acting", { status: "acting" }));
    expect(label()).toBe("Doolittle working");
    expect(
      view.query<HTMLElement>(".chat-live-activity-elapsed")?.textContent,
    ).toMatch(/^\d/u);
  } finally {
    view.dispose();
  }
});

it("keeps a fast completed tool visible as completed until its dwell expires", () => {
  vi.useFakeTimers();
  const baseMs = Date.parse("2026-11-20T00:00:00Z");
  vi.setSystemTime(baseMs + 150);
  const view = composer();
  const harnessApi: ReceiptHarnessApi = {};
  const iso = (offsetMs: number) => new Date(baseMs + offsetMs).toISOString();
  const startedAt = iso(0);
  const update = (
    type: DesktopRunUpdate["type"],
    runFields: Partial<DesktopRunUpdate["run"]>,
    activity?: DesktopRunUpdate["activity"],
  ): DesktopRunUpdate => ({
    type,
    sessionId: "chat-1",
    ...(activity ? { activity } : {}),
    run: {
      runId: "run-1",
      sessionId: "chat-1",
      roomId: "chat-1",
      source: "desktop",
      message: "",
      runDepth: "standard",
      configuredMaxIterations: 4,
      observedActionCount: 0,
      progressMode: "all",
      status: "thinking",
      localMutations: [],
      pendingApprovals: 0,
      startedAt,
      updatedAt: iso(150),
      ...runFields,
    },
  });
  try {
    view.renderElement(
      <ChatWorkspaceProvider>
        <LiveReceiptHarness
          composerProps={{ ...view.defaults, activeRequest: "run-1" }}
          harnessApi={harnessApi}
        />
      </ChatWorkspaceProvider>,
    );
    if (!harnessApi.write) throw new Error("Receipt harness did not mount.");
    const activityId = "native:fast-shell";
    const started = update(
      "action-started",
      {
        status: "acting",
        activeAction: "TERMINAL_SHELL",
        lastAction: "TERMINAL_SHELL",
        observedActionCount: 1,
        updatedAt: iso(0),
      },
      {
        id: activityId,
        action: "TERMINAL_SHELL",
        phase: "running",
        command: "nub run test:scope",
      },
    );
    const completed = update(
      "action-completed",
      {
        status: "waiting",
        activeAction: undefined,
        lastAction: "TERMINAL_SHELL",
        observedActionCount: 1,
        updatedAt: iso(100),
      },
      {
        id: activityId,
        action: "TERMINAL_SHELL",
        phase: "completed",
      },
    );
    const thinking = update("thinking", {
      status: "thinking",
      observedActionCount: 1,
      updatedAt: iso(150),
    });
    act(() =>
      harnessApi.write?.({
        "run-1": {
          latest: thinking,
          events: [started, completed, thinking],
        },
      }),
    );
    const label = () =>
      view.query<HTMLElement>(".chat-status-badge")?.textContent;
    const detail = () =>
      view.query<HTMLElement>(".chat-live-activity-detail")?.textContent;
    expect(label()).toBe("Shell command completed");
    expect(detail()).toBe("nub run test:scope");

    act(() => vi.advanceTimersByTime(1_000));
    expect(label()).toBe("Shell command completed");

    act(() => vi.advanceTimersByTime(100));
    expect(label()).toBe("Thinking");
    expect(detail()).toBeUndefined();
  } finally {
    view.dispose();
    vi.useRealTimers();
  }
});

it("surfaces backend run degradation as quiet inactivity and clears it with activity", () => {
  const view = composer();
  const harnessApi: ReceiptHarnessApi = {};
  const startedAt = new Date(Date.now() - 200_000).toISOString();
  const update = (
    type: DesktopRunUpdate["type"],
    runFields: Partial<DesktopRunUpdate["run"]> = {},
  ): DesktopRunUpdate => ({
    type,
    sessionId: "chat-1",
    run: {
      runId: "run-1",
      sessionId: "chat-1",
      roomId: "chat-1",
      source: "desktop",
      message: "",
      runDepth: "standard",
      configuredMaxIterations: 4,
      observedActionCount: 0,
      progressMode: "all",
      status: "thinking",
      localMutations: [],
      pendingApprovals: 0,
      startedAt,
      updatedAt: new Date().toISOString(),
      ...runFields,
    },
  });
  try {
    view.renderElement(
      <ChatWorkspaceProvider>
        <LiveReceiptHarness
          composerProps={{ ...view.defaults, activeRequest: "run-1" }}
          harnessApi={harnessApi}
        />
      </ChatWorkspaceProvider>,
    );
    if (!harnessApi.write) throw new Error("Receipt harness did not mount.");
    const publish = (event: DesktopRunUpdate) => {
      act(() =>
        harnessApi.write?.({
          "run-1": { latest: event, events: [event] },
        }),
      );
    };
    const badge = () => view.query<HTMLElement>(".chat-status-badge");
    const detail = () =>
      view.query<HTMLElement>(".chat-live-activity-detail")?.textContent;

    publish(update("thinking"));
    expect(badge()?.textContent).toBe("Thinking");
    expect(badge()?.getAttribute("data-status")).toBe("processing");
    expect(detail()).toBeUndefined();

    publish(
      update("degraded", {
        degraded: {
          reason: "no-meaningful-activity",
          since: new Date(Date.now() - 190_000).toISOString(),
          detectedAt: new Date().toISOString(),
          thresholdMs: 180_000,
        },
      }),
    );
    expect(badge()?.textContent).toBe("Still running");
    expect(badge()?.getAttribute("data-status")).toBe("warning");
    expect(detail()).toBe("No meaningful activity for 3 minutes");

    publish(update("thinking"));
    expect(badge()?.textContent).toBe("Thinking");
    expect(badge()?.getAttribute("data-status")).toBe("processing");
    expect(detail()).toBeUndefined();
  } finally {
    view.dispose();
  }
});

it("keeps the active-run elapsed clock moving while the window is hidden", () => {
  vi.useFakeTimers();
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  const view = composer();
  const harnessApi: ReceiptHarnessApi = {};
  const startedAt = new Date(Date.now() - 250).toISOString();
  const update: DesktopRunUpdate = {
    type: "thinking",
    sessionId: "chat-1",
    run: {
      runId: "run-1",
      sessionId: "chat-1",
      roomId: "chat-1",
      source: "desktop",
      message: "",
      runDepth: "standard",
      configuredMaxIterations: 4,
      observedActionCount: 0,
      progressMode: "all",
      status: "thinking",
      localMutations: [],
      pendingApprovals: 0,
      startedAt,
      updatedAt: new Date().toISOString(),
    },
  };
  const elapsed = () =>
    view.query<HTMLElement>(".chat-live-activity-elapsed")?.textContent;
  try {
    view.renderElement(
      <ChatWorkspaceProvider>
        <LiveReceiptHarness
          composerProps={{ ...view.defaults, activeRequest: "run-1" }}
          harnessApi={harnessApi}
        />
      </ChatWorkspaceProvider>,
    );
    if (!harnessApi.write) throw new Error("Receipt harness did not mount.");
    act(() =>
      harnessApi.write?.({
        "run-1": { latest: update, events: [update] },
      }),
    );
    expect(elapsed()).toBe("250 ms");

    act(() => vi.advanceTimersByTime(1_000));
    expect(elapsed()).toBe("1s");
    act(() => vi.advanceTimersByTime(1_000));
    expect(elapsed()).toBe("2s");

    const receiptNow = new Date(Date.parse(startedAt) + 4_500).toISOString();
    const laterReceipt: DesktopRunUpdate = {
      ...update,
      run: { ...update.run, updatedAt: receiptNow },
    };
    act(() =>
      harnessApi.write?.({
        "run-1": { latest: laterReceipt, events: [update, laterReceipt] },
      }),
    );
    expect(elapsed()).toBe("4s");
  } finally {
    view.dispose();
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

it("exposes command completions through combobox semantics", () => {
  const view = composer();
  try {
    const input = () => view.query<HTMLTextAreaElement>("textarea");
    view.render();
    expect(input()?.getAttribute("role")).toBe("combobox");
    expect(input()?.getAttribute("aria-expanded")).toBe("false");
    expect(input()?.hasAttribute("aria-controls")).toBe(false);

    view.render({
      commandSuggestions: [
        {
          command: "/review",
          category: "Review",
          description: "Inspect the current work",
        },
      ],
    });
    expect(input()?.getAttribute("aria-expanded")).toBe("true");
    expect(input()?.getAttribute("aria-controls")).toBe(
      "chat-command-completions-chat-1",
    );
    expect(input()?.getAttribute("aria-activedescendant")).toBe(
      "chat-command-option-0-chat-1",
    );
    expect(view.query<HTMLElement>('[role="listbox"]')?.id).toBe(
      "chat-command-completions-chat-1",
    );
    expect(
      view.query<HTMLElement>('[role="option"]')?.getAttribute("aria-selected"),
    ).toBe("true");
  } finally {
    view.dispose();
  }
});

it("uses validation alert semantics without a conflicting live region", () => {
  const view = composer();
  try {
    view.render({ composerValidationError: "Message cannot be empty" });
    const alert = view.query<HTMLElement>(".chat-composer-validation");
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.hasAttribute("aria-live")).toBe(false);
  } finally {
    view.dispose();
  }
});

it("hides the workspace picker once a chat is bound", () => {
  const view = composer();
  try {
    const workspace = {
      projects: [{ id: "project", name: "Coding", primaryPath: "/code" }],
      onChooseRepository: vi.fn(),
      onOpenProjectManager: vi.fn(),
      onSelectProjectForNewChat: vi.fn(),
      workspaceTarget: { kind: "unconfirmed" },
    } satisfies Partial<ChatComposerProps>;
    const trigger = () =>
      view.query<HTMLButtonElement>('button[aria-label^="Choose workspace."]');
    view.render(workspace);
    expect(trigger()).not.toBeNull();
    view.render({ ...workspace, workspaceBound: true });
    expect(trigger()).toBeNull();
    view.render({
      ...workspace,
      workspaceBound: true,
      workspaceTarget: {
        kind: "local",
        projectId: "project",
        name: "Coding",
        path: "/code",
      },
    });
    expect(trigger()).toBeNull();
    view.render({
      ...workspace,
      workspaceBound: false,
      workspaceTarget: { kind: "pending", name: "Coding" },
    });
    expect(trigger()).not.toBeNull();
  } finally {
    view.dispose();
  }
});

it("renders draft image previews only from verified managed bytes", async () => {
  const view = composer();
  const previousBridge = Object.getOwnPropertyDescriptor(window, "doolittle");
  const previousCreateObjectUrl = URL.createObjectURL;
  const previousRevokeObjectUrl = URL.revokeObjectURL;
  const image: ManagedAttachmentDescriptor = {
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a10",
    name: "draft-image.png",
    kind: "image",
    mimeType: "image/png",
    sizeBytes: 4,
    sha256: "a".repeat(64),
  };
  const bridge = {
    readChatAttachment: vi.fn(async () => ({
      descriptor: image,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })),
  };
  Object.defineProperty(window, "doolittle", {
    configurable: true,
    value: bridge,
  });
  URL.createObjectURL = vi.fn(
    () => "blob:draft-image",
  ) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL;
  try {
    view.render({
      attachedFiles: [image],
      attachmentBotId: "bot-a",
      attachmentTotalBytes: image.sizeBytes,
    });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(bridge.readChatAttachment).toHaveBeenCalledExactlyOnceWith({
      attachmentId: image.id,
      botId: "bot-a",
    });
    const preview = view.query<HTMLImageElement>(
      ".chat-file-context-chip__image",
    );
    expect(preview?.getAttribute("src")).toBe("blob:draft-image");
    expect(preview?.getAttribute("alt")).toBe("");
    expect(
      view.query<HTMLElement>(".chat-file-context-chip__name")?.textContent,
    ).toBe("draft-image.png");
  } finally {
    view.dispose();
    if (previousBridge)
      Object.defineProperty(window, "doolittle", previousBridge);
    else Reflect.deleteProperty(window, "doolittle");
    URL.createObjectURL = previousCreateObjectUrl;
    URL.revokeObjectURL = previousRevokeObjectUrl;
  }
});

it("does not read draft bytes for attachments without an image preview", async () => {
  const view = composer();
  const previousBridge = Object.getOwnPropertyDescriptor(window, "doolittle");
  const documentAttachment: ManagedAttachmentDescriptor = {
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a11",
    name: "spec.pdf",
    kind: "document",
    mimeType: "application/pdf",
    sizeBytes: 128,
    sha256: "b".repeat(64),
  };
  const bridge = { readChatAttachment: vi.fn() };
  Object.defineProperty(window, "doolittle", {
    configurable: true,
    value: bridge,
  });
  try {
    view.render({
      attachedFiles: [documentAttachment],
      attachmentBotId: "bot-a",
      attachmentTotalBytes: documentAttachment.sizeBytes,
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(bridge.readChatAttachment).not.toHaveBeenCalled();
    expect(view.query(".chat-file-context-chip__image")).toBeNull();
    expect(
      view.query<HTMLElement>(".chat-file-context-chip__name")?.textContent,
    ).toBe("spec.pdf");
  } finally {
    view.dispose();
    if (previousBridge)
      Object.defineProperty(window, "doolittle", previousBridge);
    else Reflect.deleteProperty(window, "doolittle");
  }
});
