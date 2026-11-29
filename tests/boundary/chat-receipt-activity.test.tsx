// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  invocationGroupSummary,
  ToolInvocationEvidence,
} from "../../apps/desktop/src/renderer/chat/ChatToolInvocationEvidence";
import { projectReceiptActivity } from "../../apps/desktop/src/renderer/chat/invocation-projection";
import type {
  RunReceipt,
  ToolInvocation,
} from "../../apps/desktop/src/renderer/chat/models";
import { RunReceiptView } from "../../apps/desktop/src/renderer/chat/RunReceiptView";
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

function button(name: string): HTMLButtonElement {
  const result = Array.from(host.querySelectorAll("button")).find(
    (element) =>
      (element.getAttribute("aria-label") ?? element.textContent) === name,
  );
  if (!result) throw new Error(`Missing ${name} button`);
  return result;
}

const startedAt = "2026-11-20T00:00:00Z";

function step(
  type: DesktopRunUpdate["type"],
  observedActionCount: number,
  ms: number,
  extra: Partial<DesktopRunUpdate["run"]> = {},
): DesktopRunUpdate {
  return {
    type,
    sessionId: "session",
    run: {
      runId: "run",
      sessionId: "session",
      roomId: "room",
      source: "desktop",
      message: "",
      runDepth: "standard",
      configuredMaxIterations: 4,
      observedActionCount,
      progressMode: "all",
      status: "acting",
      localMutations: [],
      pendingApprovals: 0,
      startedAt,
      updatedAt: new Date(Date.parse(startedAt) + ms).toISOString(),
      ...extra,
    },
  };
}

function renderReceipt(receipt: RunReceipt, pending = true) {
  act(() =>
    root.render(<RunReceiptView pending={pending} receipt={receipt} />),
  );
  const disclosure = host.querySelector<HTMLButtonElement>(
    'section[aria-label="Run receipt"] > button',
  );
  if (!disclosure) throw new Error("Missing run disclosure");
  act(() => disclosure.click());
}

it("renders live shell evidence through the same typed console blocks as settled evidence", () => {
  const output = [
    "Command: pnpm test",
    "Exit code: 0",
    "STDOUT:",
    "12 tests passed",
    "STDERR:",
    "deprecated warning",
  ].join("\n");
  const activity = {
    id: "tool-shell-1",
    action: "SHELL",
    phase: "completed" as const,
    command: "pnpm test",
    output,
    exitCode: 0,
    durationMs: 820,
  };
  const completed = {
    ...step("action-completed", 1, 900, {
      activeAction: "SHELL",
      lastAction: "SHELL",
      lastMeaningfulActivityAt: new Date().toISOString(),
    }),
    activity,
  };
  renderReceipt({ latest: completed, events: [completed] });

  act(() => button("Show Shell command details").click());
  // The unified card system projects the ActionResult text blob into labeled
  // console blocks instead of the receipt's former raw output dump.
  expect(host.textContent).toContain("Standard output");
  expect(host.textContent).toContain("12 tests passed");
  expect(host.textContent).toContain("Standard error");
  expect(host.textContent).toContain("deprecated warning");
  expect(host.querySelector('[data-output-block="console"]')).not.toBeNull();
});

it("projects workspace mutations as honest non-tool entries with verified facts", () => {
  const mutation = {
    action: "PATCH_FILE",
    requestedPath: "/repo/src/app.ts",
    resolvedPath: "/repo/src/app.ts",
    success: true,
    bytes: 2_048,
    replacements: 3,
    message: "Patched 3 regions.",
    recordedAt: new Date(Date.parse(startedAt) + 400).toISOString(),
  };
  const mutationEvent = step("local-mutation", 1, 400, {
    localMutations: [mutation],
    lastMeaningfulActivityAt: new Date().toISOString(),
  });
  const receipt = { latest: mutationEvent, events: [mutationEvent] };

  const { entries } = projectReceiptActivity(receipt);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    kind: "mutation",
    status: "completed",
    label: "Workspace changed",
    mutation: { success: true, bytes: 2_048, replacements: 3 },
  });

  renderReceipt(receipt);
  act(() => button("Show Workspace changed details").click());
  expect(host.textContent).toContain("2048 bytes");
  expect(host.textContent).toContain("Replacements");
  expect(host.textContent).toContain("Patched 3 regions.");
  expect(host.textContent).toContain("/repo/src/app.ts");
  // Mutation evidence never fabricates tool payload sections.
  expect(host.textContent).not.toContain("Standard output");
});

it("keeps approval entries as plain non-expandable rows", () => {
  const approvals = step("approvals", 1, 200, {
    pendingApprovals: 2,
    lastMeaningfulActivityAt: new Date().toISOString(),
  });
  const receipt = { latest: approvals, events: [approvals] };

  const { entries } = projectReceiptActivity(receipt);
  expect(entries).toMatchObject([
    { kind: "approval", status: "waiting", label: "Approval requested" },
  ]);

  renderReceipt(receipt);
  expect(host.textContent).toContain("Approval requested");
  expect(host.textContent).toContain("2 decisions pending");
  expect(
    host.querySelector('button[aria-label="Show Approval requested details"]'),
  ).toBeNull();
});

it("marks action-only completions as returned rather than tool-reported", () => {
  const started = step("action-started", 1, 100, {
    activeAction: "READ_FILE",
    lastMeaningfulActivityAt: new Date().toISOString(),
  });
  const returned = step("action-completed", 1, 350, {
    lastAction: "READ_FILE",
    lastMeaningfulActivityAt: new Date().toISOString(),
  });
  const receipt = { latest: returned, events: [started, returned] };

  const { entries } = projectReceiptActivity(receipt);
  expect(entries).toHaveLength(1);
  if (entries[0]?.kind !== "invocation")
    throw new Error("Expected invocation entry");
  expect(entries[0].invocation.completionEvidence).toBe("action-returned");
  expect(entries[0].invocation.status).toBe("completed");

  renderReceipt(receipt);
  const row = host.querySelector(".chat-activity-row-metadata");
  expect(row?.textContent).toContain("Returned");
  expect(row?.textContent).not.toContain("Completed");
});

it("reports tool-completed phases as tool-reported completions", () => {
  const activity = {
    id: "tool-read-1",
    action: "READ_FILE",
    phase: "completed" as const,
    paths: ["/repo/README.md"],
    output: "readme contents",
  };
  const completed = {
    ...step("action-completed", 1, 300, {
      lastAction: "READ_FILE",
      lastMeaningfulActivityAt: new Date().toISOString(),
    }),
    activity,
  };
  const { entries } = projectReceiptActivity({
    latest: completed,
    events: [completed],
  });
  if (entries[0]?.kind !== "invocation")
    throw new Error("Expected invocation entry");
  expect(entries[0].invocation.completionEvidence).toBe("tool-reported");
});

it("keeps entry keys stable as later events upsert the same step", () => {
  const started = step("action-started", 1, 100, {
    activeAction: "WRITE_FILE",
    lastMeaningfulActivityAt: new Date().toISOString(),
  });
  const returned = step("action-completed", 1, 250, {
    lastAction: "WRITE_FILE",
    lastMeaningfulActivityAt: new Date().toISOString(),
  });
  const early = projectReceiptActivity({
    latest: started,
    events: [started],
  });
  const late = projectReceiptActivity({
    latest: returned,
    events: [started, returned],
  });
  expect(early.entries).toHaveLength(1);
  expect(late.entries).toHaveLength(1);
  expect(late.entries[0]?.key).toBe(early.entries[0]?.key);
});

// --- Unified invocation group behavior (shared by chat + session inspector) ---

function invocation(fields: Partial<ToolInvocation>): ToolInvocation {
  return {
    id: "inv",
    action: "SHELL",
    label: "Shell command",
    status: "completed",
    evidence: "runtime",
    outputBlocks: [],
    ...fields,
  };
}

it("summarizes settled groups with honest counts instead of a generic label", () => {
  expect(
    invocationGroupSummary(
      [invocation({ id: "a" }), invocation({ id: "b" })],
      false,
    ),
  ).toEqual({ status: "completed", label: "2 steps completed" });
  expect(invocationGroupSummary([invocation({ id: "a" })], false).label).toBe(
    "Completed",
  );
  expect(
    invocationGroupSummary(
      [invocation({ id: "a" }), invocation({ id: "b", status: "cancelled" })],
      false,
    ),
  ).toEqual({ status: "completed", label: "2 steps" });
  expect(
    invocationGroupSummary(
      [
        invocation({ id: "a" }),
        invocation({ id: "b", status: "failed" }),
        invocation({ id: "c", status: "failed" }),
      ],
      false,
    ),
  ).toEqual({ status: "failed", label: "2 of 3 steps failed" });
});

it("keeps the live action label while work is active", () => {
  expect(
    invocationGroupSummary(
      [
        invocation({ id: "a" }),
        invocation({ id: "b", status: "running", label: "Reading file" }),
      ],
      true,
    ),
  ).toEqual({ status: "running", label: "Reading file" });
});

function renderGroup(invocations: ToolInvocation[], pending = false) {
  act(() =>
    root.render(
      <ToolInvocationEvidence
        invocations={invocations}
        pending={pending}
        sources={[]}
      />,
    ),
  );
  act(() => button("Tool activity").click());
}

it("pre-expands failed rows but never overrides an explicit collapse", () => {
  const failed = invocation({
    id: "bad",
    status: "failed",
    label: "Writing file",
    output: "permission denied",
  });
  const good = invocation({
    id: "good",
    label: "Reading file",
    output: "file contents",
  });
  renderGroup([good, failed]);

  // Error-first: the failed row is already open when the group opens.
  const row = button("Hide Writing file details");
  expect(host.textContent).toContain("permission denied");
  // A successful row stays collapsed.
  button("Show Reading file details");

  // The user can collapse the failed row and the choice is respected.
  act(() => row.click());
  button("Show Writing file details");
  act(() => button("Tool activity").click());
  act(() => button("Tool activity").click());
  button("Show Writing file details");
});

it("renders quiet per-action icons only for proven action families", () => {
  renderGroup([
    invocation({ id: "shell", action: "SHELL", label: "Shell command" }),
    invocation({ id: "read", action: "READ_FILE", label: "Reading file" }),
    invocation({ id: "mystery", action: "WHATEVER_NEW", label: "Future tool" }),
  ]);
  const rows = host.querySelectorAll(".chat-activity-row");
  expect(rows).toHaveLength(3);
  expect(rows[0]?.querySelector(".chat-activity-kind")).not.toBeNull();
  expect(rows[1]?.querySelector(".chat-activity-kind")).not.toBeNull();
  // Unknown actions render no kind icon rather than a misleading generic one.
  expect(rows[2]?.querySelector(".chat-activity-kind")).toBeNull();
});
