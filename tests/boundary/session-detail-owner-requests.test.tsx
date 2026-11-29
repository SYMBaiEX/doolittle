// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "../../apps/desktop/src/shared/contracts";

const desktopRequest = vi.hoisted(() =>
  vi.fn(
    async (
      path: string,
      method = "GET",
      _body?: unknown,
      _signal?: AbortSignal,
      _timeoutMs?: number,
      _botId?: string,
    ) => {
      if (path.startsWith("/sessions/messages")) {
        return { messages: [], totalMessages: 2 };
      }
      if (path.startsWith("/sessions/usage")) return { usage: undefined };
      if (path.startsWith("/sessions/continuity")) return { sessions: [] };
      if (path.startsWith("/sessions/export")) {
        return { archive: { schemaVersion: 1, messages: [] } };
      }
      if (method === "POST" && path === "/sessions/title")
        return { summary: {} };
      throw new Error(`Unexpected request: ${method} ${path}`);
    },
  ),
);

vi.mock("../../apps/desktop/src/renderer/eliza-client", () => ({
  desktopRequest,
}));

const { SessionDetail } = await import(
  "../../apps/desktop/src/renderer/sessions/SessionDetail"
);
const { useSessionArchiveTransfer } = await import(
  "../../apps/desktop/src/renderer/sessions/useSessionArchiveTransfer"
);
const { desktopQueryClient } = await import(
  "../../apps/desktop/src/renderer/lib"
);

function selectedSession(): SessionSummary {
  return {
    sessionId: "named-chat",
    botId: "bot-named",
    title: "Owned conversation",
    participants: [],
    messageCount: 2,
    preview: [],
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function button(host: HTMLElement, label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (element) => element.textContent?.trim() === label,
  );
  if (!found) throw new Error(`Missing ${label} button.`);
  return found;
}

async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 40 && !predicate(); attempt += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

function ExportProbe() {
  const transfer = useSessionArchiveTransfer({
    active: true,
    selected: selectedSession(),
    projectId: undefined,
    refresh: vi.fn(),
    openChat: vi.fn(),
  });
  return (
    <button onClick={() => void transfer.exportArchive()} type="button">
      Export probe
    </button>
  );
}

describe("session detail owner requests", () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
  let host: HTMLElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    desktopQueryClient.clear();
    desktopRequest.mockClear();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    desktopQueryClient.clear();
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  });

  it("routes transcript reads and rename through the owning bot", async () => {
    const refresh = vi.fn();
    await act(async () => {
      root.render(
        <SessionDetail
          active
          onExport={vi.fn()}
          onOpenChat={vi.fn()}
          onRefresh={refresh}
          onSelectSession={vi.fn()}
          selected={selectedSession()}
          transferring={false}
        />,
      );
    });

    await waitFor(() =>
      desktopRequest.mock.calls.some(([path]) =>
        path.startsWith("/sessions/messages"),
      ),
    );
    for (const prefix of ["/sessions/messages", "/sessions/usage"]) {
      const call = desktopRequest.mock.calls.find(([path]) =>
        path.startsWith(prefix),
      );
      expect(call?.[5]).toBe("bot-named");
    }

    await act(async () => button(host, "Rename").click());
    const input = host.querySelector<HTMLInputElement>(
      'input[aria-label="Session title"]',
    );
    if (!input) throw new Error("Missing rename input.");
    act(() => setInputValue(input, "Renamed owned conversation"));
    await act(async () => button(host, "Save").click());
    await waitFor(() =>
      desktopRequest.mock.calls.some(
        ([path, method]) => path === "/sessions/title" && method === "POST",
      ),
    );

    const renameCall = desktopRequest.mock.calls.find(
      ([path, method]) => path === "/sessions/title" && method === "POST",
    );
    expect(renameCall?.[5]).toBe("bot-named");
    expect(renameCall?.[2]).toEqual({
      sessionId: "named-chat",
      title: "Renamed owned conversation",
    });
    await waitFor(() => refresh.mock.calls.length > 0);
  });

  it("routes archive export through the owning bot", async () => {
    const createObjectURL = vi.fn(() => "blob:archive");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    try {
      await act(async () => {
        root.render(<ExportProbe />);
      });
      await act(async () => button(host, "Export probe").click());
      await waitFor(() =>
        desktopRequest.mock.calls.some(([path]) =>
          path.startsWith("/sessions/export"),
        ),
      );
      const exportCall = desktopRequest.mock.calls.find(([path]) =>
        path.startsWith("/sessions/export"),
      );
      expect(exportCall?.[5]).toBe("bot-named");
    } finally {
      anchorClick.mockRestore();
    }
  });
});
