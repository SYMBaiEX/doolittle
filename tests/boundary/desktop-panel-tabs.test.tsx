// @vitest-environment jsdom

import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PanelTabs } from "../../apps/desktop/src/renderer/components/PanelTabs";

function OverflowFixture({ onSelect }: { onSelect: (id: string) => void }) {
  const [selected, setSelected] = useState("tasks");
  return (
    <PanelTabs
      id="overflow-work"
      items={[
        { id: "tasks", label: "Queue" },
        { id: "agents", label: "Agents" },
        { id: "plans", label: "Plans" },
        { id: "inbox", label: "Inbox" },
      ]}
      label="Work views"
      onSelect={(id) => {
        onSelect(id);
        setSelected(id);
      }}
      overflowControls
      selected={selected}
    />
  );
}

it("moves workspace tab focus without replacing the selected panel", async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const onSelect = vi.fn();

  try {
    act(() =>
      root.render(
        <PanelTabs
          id="work"
          items={[
            { id: "tasks", label: "Queue" },
            { id: "runs", label: "Runs", panelId: "runs-panel" },
          ]}
          label="Work views"
          onSelect={onSelect}
          selected="tasks"
        />,
      ),
    );
    const queue = container.querySelector<HTMLButtonElement>("#work-tasks-tab");
    const runs = container.querySelector<HTMLButtonElement>("#work-runs-tab");
    const tablist = container.querySelector<HTMLElement>('[role="tablist"]');
    expect(queue?.getAttribute("aria-controls")).toBe("work-panel");
    expect(runs?.getAttribute("aria-controls")).toBe("runs-panel");
    // Regression: the visible selected tab is the sole tab stop. The
    // scrollport must not intercept keyboard entry as a tabindex=0 element.
    expect(queue?.tabIndex).toBe(0);
    expect(runs?.tabIndex).toBe(-1);
    expect(tablist?.hasAttribute("tabindex")).toBe(false);

    await act(async () => {
      queue?.focus();
      queue?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(document.activeElement).toBe(runs);
    expect(queue?.getAttribute("aria-selected")).toBe("true");
    expect(onSelect).not.toHaveBeenCalled();

    act(() => {
      expect(
        runs?.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "Enter",
          }),
        ),
      ).toBe(true);
    });
    expect(onSelect).not.toHaveBeenCalled();

    // jsdom does not synthesize the native button click after Enter.
    act(() => runs?.click());
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("runs");
    onSelect.mockClear();

    act(() => {
      runs?.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
    });
    expect(onSelect).not.toHaveBeenCalled();

    act(() => {
      runs?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, button: 0, detail: 1 }),
      );
    });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("runs");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("exposes overflow controls only when needed and snaps to tab boundaries", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let resize = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const onSelect = vi.fn();

  try {
    act(() => root.render(<OverflowFixture onSelect={onSelect} />));
    const list = host.querySelector<HTMLElement>('[role="tablist"]');
    if (!list?.parentElement) throw new Error("Missing tab rail");
    let width = 300;
    Object.defineProperty(list.parentElement, "clientWidth", {
      get: () => width,
    });
    Object.defineProperties(list, {
      clientWidth: { get: () => width - 64 },
      scrollWidth: { get: () => 500 },
    });
    const geometry = [
      { left: 0, width: 90 },
      { left: 100, width: 100 },
      { left: 210, width: 100 },
      { left: 320, width: 140 },
    ];
    [...list.children].forEach((tab, index) => {
      const box = geometry[index];
      if (!box) return;
      Object.defineProperties(tab, {
        offsetLeft: { configurable: true, get: () => box.left },
        offsetWidth: { configurable: true, get: () => box.width },
      });
    });
    list.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
      const left = typeof options === "number" ? options : (options?.left ?? 0);
      list.scrollLeft = Math.max(0, Math.min(500 - list.clientWidth, left));
      list.dispatchEvent(new Event("scroll"));
    });
    const arrow = (direction: string) =>
      host.querySelector<HTMLButtonElement>(
        `[aria-label="Scroll work views ${direction}"]`,
      );
    expect(arrow("right")).toBeNull();
    act(() => resize());
    expect(arrow("left")?.getAttribute("aria-disabled")).toBe("true");
    expect(arrow("right")?.getAttribute("aria-disabled")).toBe("false");
    expect(list.contains(arrow("right"))).toBe(false);

    act(() => arrow("right")?.focus());
    act(() => arrow("right")?.click());
    expect(list.scrollLeft).toBe(100);
    expect(arrow("right")?.getAttribute("aria-disabled")).toBe("false");
    act(() => arrow("right")?.click());
    expect(list.scrollLeft).toBe(264);
    expect(arrow("right")?.getAttribute("aria-disabled")).toBe("true");
    expect(arrow("left")?.getAttribute("aria-disabled")).toBe("false");
    expect(document.activeElement).toBe(arrow("right"));
    vi.mocked(list.scrollTo).mockClear();
    act(() => arrow("right")?.click());
    expect(list.scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(arrow("right"));
    expect(onSelect).not.toHaveBeenCalled();
    act(() => arrow("left")?.focus());
    act(() => arrow("left")?.click());
    expect(list.scrollLeft).toBe(100);
    act(() => arrow("left")?.click());
    expect(list.scrollLeft).toBe(0);
    expect(arrow("left")?.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(arrow("left"));
    vi.mocked(list.scrollTo).mockClear();
    act(() => arrow("left")?.click());
    expect(list.scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(arrow("left"));

    const queue = host.querySelector<HTMLButtonElement>(
      "#overflow-work-tasks-tab",
    );
    const inbox = host.querySelector<HTMLButtonElement>(
      "#overflow-work-inbox-tab",
    );
    // The scrollport is not a tab stop; keyboard navigation starts directly
    // on the selected tab and moves among tabs without changing selection.
    act(() => queue?.focus());
    expect(document.activeElement).toBe(queue);
    await act(async () => {
      queue?.focus();
      queue?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "End" }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(inbox);
    expect(queue?.getAttribute("aria-selected")).toBe("true");
    expect(onSelect).not.toHaveBeenCalled();
    await act(async () => {
      inbox?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(queue);
    expect(queue?.getAttribute("aria-selected")).toBe("true");
    expect(onSelect).not.toHaveBeenCalled();
    vi.mocked(list.scrollTo).mockClear();
    act(() => {
      inbox?.focus();
      inbox?.click();
    });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("inbox");
    expect(inbox?.getAttribute("aria-selected")).toBe("true");
    expect(list.scrollLeft).toBe(264);

    // Enough space for all labels removes the arrows, including their width.
    act(() => arrow("left")?.focus());
    width = 520;
    act(() => resize());
    expect(arrow("left")).toBeNull();
    expect(arrow("right")).toBeNull();
    expect(document.activeElement).toBe(inbox);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
  expect(disconnect).toHaveBeenCalledOnce();
});
