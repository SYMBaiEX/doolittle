// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {
  SourceReference,
  ToolInvocationOutputBlock,
} from "../../apps/desktop/src/renderer/chat/models";
import { ToolOutputBlocks } from "../../apps/desktop/src/renderer/components/tool-output-blocks";

const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
const originalClipboard = Object.getOwnPropertyDescriptor(
  navigator,
  "clipboard",
);
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const writeText = vi.fn<(value: string) => Promise<void>>();

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  if (originalClipboard)
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

function render(
  blocks: ToolInvocationOutputBlock[],
  sources: SourceReference[] = [],
) {
  act(() =>
    root.render(<ToolOutputBlocks blocks={blocks} sources={sources} />),
  );
}

function button(name: string): HTMLButtonElement {
  const result = Array.from(host.querySelectorAll("button")).find(
    (element) =>
      (element.getAttribute("aria-label") ?? element.textContent) === name,
  );
  if (!result) throw new Error(`Missing ${name} button`);
  return result;
}

it("keeps console blocks preformatted with stream chrome and exact copy text", async () => {
  const text = "first line\n  indented <literal>\nlast line";
  render([
    {
      type: "console",
      id: "stdout",
      stream: "stdout",
      text,
      truncated: true,
    },
  ]);

  const output = host.querySelector('section[aria-label="Standard output"]');
  expect(output?.querySelector("pre")?.textContent).toBe(text);
  expect(output?.querySelector("h1")).toBeNull();
  expect(host.textContent).toContain("Source truncated");
  expect(host.querySelector('[data-output-block="console"]')).not.toBeNull();
  await act(async () => button("Copy output").click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
});

it("renders typed diffs with addition, removal, and header lines", async () => {
  const diff = "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-before\n+after";
  render([{ type: "diff", id: "diff", diff }]);

  expect(host.querySelector('[data-diff-line="header"]')?.textContent).toBe(
    "--- a/a.ts\n",
  );
  expect(host.querySelector('[data-diff-line="removed"]')?.textContent).toBe(
    "-before\n",
  );
  expect(host.querySelector('[data-diff-line="added"]')?.textContent).toBe(
    "+after",
  );
  await act(async () => button("Copy diff").click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(diff);
});

it("formats typed JSON in a collapsible region while copying the source payload", async () => {
  const json = '{"ok":true,"items":[1,2]}';
  render([{ type: "json", id: "json", json }]);

  const output = host.querySelector('section[aria-label="JSON"]');
  const disclosure = output?.querySelector("details");
  expect(disclosure?.hasAttribute("open")).toBe(true);
  expect(disclosure?.querySelector("summary")?.textContent).toBe(
    "Formatted JSON",
  );
  expect(output?.querySelector("pre")?.textContent).toBe(
    JSON.stringify(JSON.parse(json), null, 2),
  );
  await act(async () => button("Copy JSON").click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(json);
});

it("renders only typed markdown as rich markdown and preserves link safety", () => {
  render([
    {
      type: "markdown",
      id: "markdown",
      markdown:
        "### Findings\n\n[safe](https://example.com) [injected](javascript:alert(1))\n\n| A | B |\n| - | - |\n| 1 | 2 |",
    },
    {
      type: "text",
      id: "literal",
      text: "### Not a heading\n\n[not a link](https://example.com)",
    },
  ]);

  const rich = host.querySelector('section[aria-label="Result"]');
  expect(rich?.querySelector("h3")?.textContent).toBe("Findings");
  expect(rich?.querySelector("table")).not.toBeNull();
  expect(rich?.querySelector('a[href^="javascript:"]')).toBeNull();
  expect(rich?.innerHTML ?? "").not.toContain("javascript:");
  expect(rich?.textContent).toContain("injected");

  const literal = host.querySelector('section[aria-label="Output"]');
  expect(literal?.querySelector("pre")?.textContent).toBe(
    "### Not a heading\n\n[not a link](https://example.com)",
  );
  expect(literal?.querySelector("h3")).toBeNull();
  expect(literal?.querySelector('[data-streamdown="link"]')).toBeNull();
});

it("uses code chrome and language labels for typed code blocks", async () => {
  const code = "const answer: number = 42;\nconsole.log(answer);";
  render([{ type: "code", id: "code", language: "typescript", code }]);

  const figure = host.querySelector('figure[data-language="typescript"]');
  expect(figure?.textContent).toContain("TypeScript");
  expect(figure?.querySelector("code")?.textContent).toBe(code);
  await act(async () => button("Copy code").click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(code);
});

it("renders source references through the same HTTP-only safety boundary", () => {
  render(
    [{ type: "sources", id: "sources", sourceIds: ["safe", "unsafe"] }],
    [
      {
        id: "safe",
        title: "Example source",
        url: "https://example.com/reference",
        excerpt: "Relevant evidence.",
      },
      {
        id: "unsafe",
        title: "Unsafe source",
        url: "javascript:alert(1)",
      },
    ],
  );

  const sources = host.querySelector('section[aria-label="Sources"]');
  expect(
    sources?.querySelector<HTMLAnchorElement>(
      'a[href="https://example.com/reference"]',
    )?.textContent,
  ).toContain("Example source");
  expect(sources?.textContent).toContain("Relevant evidence.");
  expect(sources?.textContent).not.toContain("Unsafe source");
  expect(sources?.querySelector('a[href^="javascript:"]')).toBeNull();
});

it("shows artifact references as honest metadata without dead actions", () => {
  render([
    {
      type: "artifact-ref",
      id: "artifact",
      artifact: {
        id: "artifact-1",
        name: "diagram.svg",
        kind: "image",
        mimeType: "image/svg+xml",
        sizeBytes: 2_048,
      },
    },
  ]);

  const artifact = host.querySelector('[data-output-block="artifact-ref"]');
  expect(artifact?.textContent).toContain("diagram.svg");
  expect(artifact?.textContent).toContain("image/svg+xml");
  expect(artifact?.textContent).toContain("2 KB");
  expect(artifact?.querySelector("button")).toBeNull();
});
