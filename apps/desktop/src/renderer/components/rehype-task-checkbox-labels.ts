import type { Element, Nodes } from "hast";

/**
 * GFM task lists render as `<li><input type="checkbox" disabled> item text`:
 * the input is disabled and its label is a sibling text run rather than a
 * `<label>` element, so the control exposes no accessible name and screen
 * readers announce an unnamed checkbox. rehype-gfm cannot fix this upstream
 * because the mapping from item text to control name is a product decision,
 * so this small rehype plugin names each task checkbox from its own list
 * item's inline text. It runs after sanitize/harden in the Streamdown plugin
 * chain; the label is plain extracted text, never markup.
 */

function isElement(node: Nodes): node is Element {
  return node.type === "element";
}

/** Text of one task item, excluding nested task lists. */
function collectInlineText(element: Element, parts: string[]): void {
  for (const child of element.children) {
    if (child.type === "text") {
      parts.push(child.value);
    } else if (
      isElement(child) &&
      child.tagName !== "input" &&
      child.tagName !== "ul" &&
      child.tagName !== "ol"
    ) {
      collectInlineText(child, parts);
    }
  }
}

/**
 * The checkbox owned by one task list item. Tight lists place it directly in
 * the `<li>`; loose lists nest it inside the first paragraph. Nested list
 * subtrees own their own checkboxes and are never adopted here.
 */
function findItemCheckbox(element: Element): Element | null {
  for (const child of element.children) {
    if (!isElement(child)) continue;
    if (child.tagName === "input" && child.properties?.type === "checkbox") {
      return child;
    }
    if (
      child.tagName === "ul" ||
      child.tagName === "ol" ||
      child.tagName === "li"
    ) {
      continue;
    }
    const nested = findItemCheckbox(child);
    if (nested) return nested;
  }
  return null;
}

function labelTaskItems(node: Nodes): void {
  if (!isElement(node)) {
    if ("children" in node && Array.isArray(node.children)) {
      for (const child of node.children) labelTaskItems(child);
    }
    return;
  }
  if (node.tagName === "li") {
    const checkbox = findItemCheckbox(node);
    if (checkbox?.properties && checkbox.properties.ariaLabel === undefined) {
      const parts: string[] = [];
      collectInlineText(node, parts);
      const label = parts.join("").replace(/\s+/g, " ").trim();
      if (label.length > 0) checkbox.properties.ariaLabel = label;
    }
  }
  for (const child of node.children) labelTaskItems(child);
}

export function rehypeTaskCheckboxLabels() {
  return (tree: Nodes) => {
    labelTaskItems(tree);
  };
}
