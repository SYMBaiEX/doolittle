// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "../../apps/desktop/src/shared/contracts";

const desktopRequest = vi.hoisted(() =>
  vi.fn(
    async (
      path: string,
      _method?: string,
      _body?: unknown,
      _signal?: AbortSignal,
      _timeoutMs?: number,
      _botId?: string,
    ) => {
      if (path.startsWith("/sessions/search")) {
        return {
          hits: [
            {
              sessionId: "content-match",
              createdAt: "2026-11-20T00:00:00.000Z",
              role: "assistant",
              text: "persisted marigold evidence",
            },
          ],
        };
      }
      throw new Error(`Unexpected request: ${path}`);
    },
  ),
);

vi.mock("../../apps/desktop/src/renderer/eliza-client", () => ({
  desktopRequest,
}));

const { SessionListPanel } = await import(
  "../../apps/desktop/src/renderer/sessions/SessionListPanel"
);
const { desktopQueryClient } = await import(
  "../../apps/desktop/src/renderer/lib"
);

function session(
  sessionId: string,
  fields: Partial<SessionSummary> = {},
): SessionSummary {
  return {
    sessionId,
    title: sessionId,
    botId: "bot-named",
    participants: [],
    messageCount: 2,
    preview: [],
    ...fields,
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

describe("desktop conversation search list", () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
  let host: HTMLElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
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
    vi.useRealTimers();
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  });

  it("scopes full-text search to the conversation owner without dropping title matches", async () => {
    act(() =>
      root.render(
        <SessionListPanel
          active
          onSelect={vi.fn()}
          selectedId=""
          sessions={[
            session("title-match", { title: "Marigold rollout" }),
            session("content-match", { title: "Release checklist" }),
            session("unowned-draft", {
              botId: undefined,
              messageCount: 0,
            }),
          ]}
        />,
      ),
    );
    const input = host.querySelector<HTMLInputElement>(
      'input[aria-label="Search conversations"]',
    );
    if (!input) throw new Error("Missing conversation search input.");

    act(() => setInputValue(input, "marigold"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const searchCall = desktopRequest.mock.calls.find(([path]) =>
      path.startsWith("/sessions/search"),
    );
    expect(searchCall?.[0]).toContain("query=marigold");
    expect(searchCall?.[5]).toBe("bot-named");
    expect(host.textContent).toContain("Marigold rollout");
    expect(host.textContent).toContain("Release checklist");
    expect(host.textContent).toContain(
      "Message match · persisted marigold evidence",
    );
    expect(host.textContent).not.toContain("unowned-draft");
  });
});
