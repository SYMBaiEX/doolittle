// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageContent } from "../../apps/desktop/src/renderer/components/MessageContent";
import { highlightMessageCode } from "../../apps/desktop/src/renderer/components/message-code-highlight";

describe("desktop source in chat", () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
  let host: HTMLDivElement;
  let root: Root;
  const writeText = vi.fn(async (_text: string) => undefined);
  const previousClipboard = Object.getOwnPropertyDescriptor(
    navigator,
    "clipboard",
  );

  beforeEach(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    if (previousClipboard)
      Object.defineProperty(navigator, "clipboard", previousClipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  });

  function button(name: string) {
    const element = Array.from(host.querySelectorAll("button")).find(
      (node) => node.getAttribute("aria-label") === name,
    );
    if (!element) throw new Error(`Expected ${name} control.`);
    return element;
  }

  it("names fenced files and keeps original whitespace through wrapping, expanding, and copying", async () => {
    const original = [
      "  <not-an-element value='literal'>  ",
      ...Array<string>(21).fill("  sample	"),
      "",
    ].join("\n");
    const markdown = [
      "See the `example` below.",
      "",
      '```text filename="src/long example.txt"',
      original,
      "```",
    ].join("\n");
    act(() => root.render(<MessageContent content={markdown} />));

    const figure = host.querySelector(
      'figure[aria-label="src/long example.txt"]',
    );
    expect(figure?.querySelector("code")?.textContent).toBe(original);
    expect(figure?.querySelector("not-an-element")).toBeNull();
    expect(
      host.querySelector('[data-streamdown="inline-code"]')?.textContent,
    ).toBe("example");
    const scroll = host.querySelector(
      'section[aria-label="src/long example.txt code"]',
    );
    expect(scroll?.getAttribute("tabindex")).toBe("0");
    expect(button("Wrap lines").getAttribute("aria-pressed")).toBe("false");

    act(() => button("Wrap lines").click());
    act(() => button("Expand code").click());
    expect(button("Wrap lines").getAttribute("aria-pressed")).toBe("true");
    expect(scroll?.hasAttribute("data-wrapped")).toBe(true);
    expect(scroll?.hasAttribute("data-expanded")).toBe(true);
    await act(async () => button("Copy code").click());
    expect(writeText).toHaveBeenCalledWith(original);
  });

  it("keeps streamed patch signs and source intact while distinguishing change and metadata lines", async () => {
    const patch =
      "--- a/main.ts\n+++ b/main.ts\n@@ -1 +1 @@\n-const previous = 1;\n+const updated = 2;";
    act(() =>
      root.render(
        <MessageContent content={["```diff", patch].join("\n")} pending />,
      ),
    );
    expect(host.querySelector('[data-code-change="header"]')?.textContent).toBe(
      "--- a/main.ts",
    );
    expect(
      host.querySelector('[data-code-change="removed"]')?.textContent,
    ).toBe("-const previous = 1;");
    expect(host.querySelector('[data-code-change="added"]')?.textContent).toBe(
      "+const updated = 2;",
    );
    expect(host.querySelector("figure")?.textContent).toContain("Streaming");
    await act(async () => button("Copy partial code").click());
    expect(writeText).toHaveBeenCalledWith(patch);
  });

  it("colors known syntax without altering or injecting source text", async () => {
    const source = 'const label = "<script>literal</script>";\n// Keep this';
    const lines = await highlightMessageCode(source, "typescript");
    expect(
      lines?.map((line) => line.map(({ text }) => text).join("")).join("\n"),
    ).toBe(source);
    expect(lines?.flat()).toEqual(
      expect.arrayContaining([
        { text: "const", role: "keyword" },
        { text: "// Keep this", role: "comment" },
      ]),
    );
    expect(
      await highlightMessageCode(source, "unknown-language"),
    ).toBeUndefined();
  });

  it("renders GFM tables, task lists, strikethrough, autolinks, and footnotes", () => {
    const markdown = [
      "- [x] finished",
      "- [ ] pending",
      "",
      "A note.[^1] ~~removed~~ https://example.com",
      "",
      "[^1]: footnote text",
      "",
      "| Feature | Status |",
      "| --- | --- |",
      "| Tables | Ready |",
    ].join("\n");
    act(() => root.render(<MessageContent content={markdown} />));

    const taskList = host.querySelector("ul.contains-task-list");
    const boxes = Array.from(
      taskList?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ??
        [],
    );
    expect(boxes).toHaveLength(2);
    expect(boxes.map((box) => box.checked)).toEqual([true, false]);
    expect(boxes.every((box) => box.disabled)).toBe(true);
    // Task checkboxes are disabled inputs whose item text is a sibling rather
    // than a label, so the renderer names each control from its item text.
    expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual([
      "finished",
      "pending",
    ]);
    expect(host.querySelector("del")?.textContent).toBe("removed");
    expect(
      Array.from(host.querySelectorAll('[data-streamdown="link"]')).some(
        (link) => link.textContent === "https://example.com",
      ),
    ).toBe(true);

    const reference = host.querySelector<HTMLAnchorElement>(
      'a[href="#user-content-fn-1"]',
    );
    const backref = host.querySelector<HTMLAnchorElement>(
      'a[href="#user-content-fnref-1"]',
    );
    expect(reference?.textContent).toBe("1");
    expect(reference?.target).toBe("");
    expect(backref?.target).toBe("");
    expect(host.querySelector("section.footnotes")?.textContent).toContain(
      "footnote text",
    );

    expect(host.querySelector("th")?.textContent).toBe("Feature");
    expect(host.querySelector("td")?.textContent).toBe("Tables");
    expect(host.querySelector('button[title="Copy table"]')).not.toBeNull();
  });

  it("names task checkboxes from inline item text without adopting nested items", () => {
    const markdown = [
      "- [ ] review the **diff** in `src/app.ts`",
      "  - [ ] nested subtask",
      "- [x] https://example.com linked task",
    ].join("\n");
    act(() => root.render(<MessageContent content={markdown} />));

    const boxes = Array.from(
      host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    );
    expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual([
      "review the diff in src/app.ts",
      "nested subtask",
      "https://example.com linked task",
    ]);
  });

  it("keeps unsafe links inert while allowing same-document references", () => {
    act(() =>
      root.render(
        <MessageContent
          content={
            "[safe](https://example.com) [injected](javascript:alert(1)) [local](#details)"
          }
        />,
      ),
    );

    expect(host.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(host.innerHTML).not.toContain("javascript:");
    expect(host.textContent).toContain("injected");
    expect(
      Array.from(host.querySelectorAll('[data-streamdown="link"]')).some(
        (link) => link.textContent === "safe",
      ),
    ).toBe(true);
    const local = host.querySelector<HTMLAnchorElement>(
      'a[href="#user-content-details"]',
    );
    expect(local?.textContent).toBe("local");
    expect(local?.target).toBe("");
  });

  it("labels Mermaid and math fences honestly as source while the optional renderers are absent", () => {
    const markdown = [
      "```mermaid",
      "graph TD; A-->B;",
      "```",
      "",
      "```math",
      "x^2 + y^2 = z^2",
      "```",
    ].join("\n");
    act(() => root.render(<MessageContent content={markdown} />));

    const mermaid = host.querySelector('figure[data-language="mermaid"]');
    expect(mermaid?.textContent).toContain("Mermaid source");
    expect(mermaid?.querySelector("code")?.textContent).toBe(
      "graph TD; A-->B;",
    );
    expect(mermaid?.querySelector('[data-streamdown="mermaid"]')).toBeNull();
    const math = host.querySelector('figure[data-language="math"]');
    expect(math?.textContent).toContain("Math source");
    expect(math?.querySelector("code")?.textContent).toBe("x^2 + y^2 = z^2");
  });
});
