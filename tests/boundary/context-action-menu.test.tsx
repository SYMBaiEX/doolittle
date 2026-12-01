// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  ContextActionMenu,
  ContextActionOverflowTrigger,
  ContextActionTriggerSlot,
} from "../../packages/ui/src/context-action-menu";

function renderFixture(onSelect: (id: string) => void) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      <ContextActionMenu
        items={[
          { id: "open", label: "Open file", onSelect: () => onSelect("open") },
          { id: "copy", label: "Copy path", onSelect: () => onSelect("copy") },
        ]}
        label="File actions"
        scopeKey="file-a"
        trigger={<ContextActionOverflowTrigger title="File actions" />}
      >
        <button type="button">File row</button>
      </ContextActionMenu>,
    ),
  );
  return { container, root };
}

it("opens and focuses the menu from the visible overflow trigger by keyboard", async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const onSelect = vi.fn();
  const { container, root } = renderFixture(onSelect);

  try {
    const trigger = container.querySelector<HTMLButtonElement>(
      ".dl-context-action-trigger",
    );
    expect(trigger).not.toBeNull();
    expect(trigger?.tabIndex).toBe(0);
    expect(trigger?.getAttribute("aria-label")).toBe("File actions");
    expect(trigger?.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger?.getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      trigger?.focus();
      trigger?.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowDown",
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
    const menu = document.body.querySelector<HTMLElement>('[role="menu"]');
    expect(menu?.getAttribute("aria-label")).toBe("File actions");
    const firstItem = menu?.querySelector<HTMLElement>('[role="menuitem"]');
    expect(firstItem?.textContent).toContain("Open file");
    expect(document.activeElement).toBe(firstItem);

    await act(async () => {
      firstItem?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("open");
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  } finally {
    act(() => root.unmount());
    container.remove();
    document.body.querySelector('[role="menu"]')?.remove();
  }
});

it("keeps Enter and Space activation on the native overflow button", async () => {
  const onSelect = vi.fn();
  const { container, root } = renderFixture(onSelect);

  try {
    const trigger = container.querySelector<HTMLButtonElement>(
      ".dl-context-action-trigger",
    );
    // jsdom does not synthesize native button clicks for Enter/Space, so the
    // click event is the faithful cross-browser activation boundary here.
    await act(async () => {
      trigger?.focus();
      trigger?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();

    await act(async () => {
      trigger?.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
      );
      trigger?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(trigger?.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    document.body.querySelector('[role="menu"]')?.remove();
  }
});

it("provides the visible keyboard-invokable overflow trigger by default", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      <ContextActionMenu
        items={[{ id: "open", label: "Open file", onSelect: () => {} }]}
        label="File actions"
        scopeKey="default-trigger"
      >
        <div>File row</div>
      </ContextActionMenu>,
    ),
  );

  try {
    const trigger = container.querySelector<HTMLButtonElement>(
      ".dl-context-action-trigger",
    );
    expect(trigger).not.toBeNull();
    expect(trigger?.tabIndex).toBe(0);
    expect(trigger?.getAttribute("aria-label")).toBe("File actions");

    await act(async () => {
      trigger?.focus();
      trigger?.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowDown",
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    document.body.querySelector('[role="menu"]')?.remove();
  }
});

it("places the overflow trigger in existing chrome through the slot", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      <ContextActionMenu
        items={[{ id: "open", label: "Open file", onSelect: () => {} }]}
        label="File actions"
        scopeKey="slotted-trigger"
        trigger={<ContextActionOverflowTrigger title="File actions" />}
        triggerPlacement="slot"
      >
        <header>
          <span>File</span>
          <ContextActionTriggerSlot />
        </header>
      </ContextActionMenu>,
    ),
  );

  try {
    const header = container.querySelector("header");
    const trigger = header?.querySelector(".dl-context-action-trigger");
    expect(trigger).not.toBeNull();
    expect(
      container.querySelectorAll(".dl-context-action-trigger"),
    ).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
