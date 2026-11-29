import type { RunToolActivity } from "@doolittle/contracts/run";
import {
  formatToolPayload,
  safeHttpMessageUrl,
  type ToolActivity,
  type ToolActivityStatus,
  type WebSearchResult,
  webSearchResults,
} from "../components/message-output";
import {
  type ToolDetails,
  toolActivityDetails,
} from "../components/tool-activity-details";
import type {
  RunReceipt,
  SourceReference,
  ToolInvocation,
  ToolInvocationOutputBlock,
  ToolInvocationStatus,
} from "./models";
import {
  lastMutation,
  type RunActivityItem,
  runActivityItems,
} from "./run-activity";

/**
 * Normalized invocation projection shared by the message-level presentation
 * adapter and the run receipt surface. Both consume the same conservative
 * evidence extraction so live, error, mutation, and settled timelines render
 * one honest set of cards instead of parallel projections.
 */

function embeddedInvocationStatus(
  status: ToolActivityStatus,
): ToolInvocationStatus {
  switch (status) {
    case "completed":
      return "completed";
    case "error":
      return "failed";
    case "running":
      return "running";
    default:
      return "queued";
  }
}

function runtimeInvocationStatus(
  status: RunActivityItem["status"],
): ToolInvocationStatus {
  switch (status) {
    case "complete":
      return "completed";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "unreported":
      return "unreported";
    case "running":
      return "running";
    case "waiting":
      return "waiting";
    default:
      return "queued";
  }
}

function extractionStatus(
  status: RunActivityItem["status"],
): ToolActivityStatus {
  if (status === "failed" || status === "cancelled") return "error";
  if (status === "running" || status === "queued" || status === "waiting") {
    return "running";
  }
  return "completed";
}

function isJsonPayloadText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

function sameJsonPayload(left: string, right: string): boolean {
  try {
    return (
      JSON.stringify(JSON.parse(left)) === JSON.stringify(JSON.parse(right))
    );
  } catch {
    return false;
  }
}

function payloadBlock(
  id: string,
  text: string,
  markdown: boolean,
): ToolInvocationOutputBlock {
  if (markdown) return { type: "markdown", id, markdown: text };
  if (isJsonPayloadText(text)) return { type: "json", id, json: text };
  return { type: "text", id, text };
}

/**
 * Project displayable tool evidence without guessing unknown payloads into
 * Markdown. This mirrors the existing detail surface: structured shell streams
 * and diffs become typed blocks, while the raw payload remains available when
 * it carries evidence not represented by those blocks.
 */
export function outputBlocksFromToolActivity(
  activity: ToolActivity,
  details: ToolDetails,
  invocationId: string,
  sourceIds: readonly string[],
): ToolInvocationOutputBlock[] {
  const blocks: ToolInvocationOutputBlock[] = [];
  if (details.stdout) {
    blocks.push({
      type: "console",
      id: `${invocationId}:stdout`,
      stream: "stdout",
      text: details.stdout,
    });
  }
  if (details.stderr) {
    blocks.push({
      type: "console",
      id: `${invocationId}:stderr`,
      stream: "stderr",
      text: details.stderr,
    });
  }
  if (details.diff) {
    blocks.push({
      type: "diff",
      id: `${invocationId}:diff`,
      diff: details.diff,
    });
  }
  if (details.output) {
    blocks.push(
      payloadBlock(
        `${invocationId}:result`,
        details.output,
        details.outputMarkdown,
      ),
    );
  }
  if (details.error) {
    blocks.push({
      type: "console",
      id: `${invocationId}:error-output`,
      stream: "stderr",
      text: details.error,
    });
  }

  const rawOutput = formatToolPayload(activity.output);
  const duplicatesResult =
    details.output !== undefined &&
    (rawOutput === details.output ||
      sameJsonPayload(rawOutput, details.output));
  const hasStructuredOutput = Boolean(
    details.stdout ||
      details.stderr ||
      details.diff ||
      details.output ||
      details.error,
  );
  // Raw input/output remain on the invocation for audit/copy compatibility.
  // Only promote raw output into a block when no structured projection exists;
  // otherwise a part renderer would show the full payload twice.
  if (rawOutput && !duplicatesResult && !hasStructuredOutput) {
    blocks.push(payloadBlock(`${invocationId}:raw-output`, rawOutput, false));
  }
  if (sourceIds.length) {
    blocks.push({
      type: "sources",
      id: `${invocationId}:sources`,
      sourceIds: [...sourceIds],
    });
  }
  return blocks;
}

function hashSourceUrl(url: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < url.length; index += 1) {
    hash ^= url.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function createSourceCollector() {
  const sources: SourceReference[] = [];
  const idsByUrl = new Map<string, string>();
  const urlsById = new Map<string, string>();

  return {
    add(results: readonly WebSearchResult[], invocationId: string): string[] {
      const ids: string[] = [];
      for (const result of results) {
        let id = idsByUrl.get(result.url);
        if (!id) {
          const base = `source-${hashSourceUrl(result.url)}`;
          id = base;
          for (
            let suffix = 2;
            urlsById.has(id) && urlsById.get(id) !== result.url;
            suffix += 1
          ) {
            id = `${base}-${suffix}`;
          }
          idsByUrl.set(result.url, id);
          urlsById.set(id, result.url);
          sources.push({
            id,
            title: result.title,
            url: result.url,
            ...(result.excerpt ? { excerpt: result.excerpt } : {}),
            ...(result.publishDate ? { publishDate: result.publishDate } : {}),
            invocationId,
          });
        }
        if (!ids.includes(id)) ids.push(id);
      }
      return ids;
    },
    list(): SourceReference[] {
      return sources;
    },
  };
}

export type SourceCollector = ReturnType<typeof createSourceCollector>;

function sourceDisplayText(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/gu, " ").trim();
  if (!cleaned) return undefined;
  return cleaned.length <= limit
    ? cleaned
    : `${cleaned.slice(0, limit - 1).trimEnd()}…`;
}

/**
 * Admit structured source metadata projected by the runtime. Persisted activity
 * is still treated as untrusted JSON here: URLs and field shapes are validated
 * before they join the same collector as legacy embedded search evidence.
 */
function runtimeActivitySourceResults(
  activity: RunToolActivity | undefined,
): WebSearchResult[] {
  const input: unknown = (activity as { sources?: unknown } | undefined)
    ?.sources;
  if (!Array.isArray(input)) return [];
  return input.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      return [];
    const record = candidate as Record<string, unknown>;
    const url =
      typeof record.url === "string" ? safeHttpMessageUrl(record.url) : null;
    if (!url) return [];
    const title = sourceDisplayText(record.title, 180) ?? url;
    const excerpt = sourceDisplayText(record.excerpt, 480);
    const publishDate = sourceDisplayText(record.publishDate, 80);
    return [
      {
        title,
        url,
        ...(excerpt ? { excerpt } : {}),
        ...(publishDate ? { publishDate } : {}),
      },
    ];
  });
}

function runtimeWebSearchResults(
  activity: RunToolActivity | undefined,
): WebSearchResult[] {
  return [
    ...runtimeActivitySourceResults(activity),
    ...webSearchResults(activity?.output),
  ];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== "string" || !value.trimStart().startsWith("{")) {
    return undefined;
  }
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return undefined;
  }
}

function numericDuration(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/** Recover duration only from structured legacy payload fields, never by parsing prose. */
function embeddedDurationMs(activity: ToolActivity): number | undefined {
  const output = asRecord(activity.output);
  const data = asRecord(output?.data) ?? output;
  const command = asRecord(data?.commandResult) ?? data;
  for (const candidate of [
    command?.durationMs,
    output?.durationMs,
    data?.durationMs,
  ]) {
    const duration = numericDuration(candidate);
    if (duration !== undefined) return duration;
  }
  return undefined;
}

/** Normalize one legacy embedded tool event into the shared invocation model. */
export function embeddedInvocation(
  activity: ToolActivity,
  sources: SourceCollector,
): ToolInvocation {
  const details = toolActivityDetails(activity);
  const durationMs = embeddedDurationMs(activity);
  const id = activity.id;
  const sourceIds = sources.add(webSearchResults(activity.output), id);
  return {
    id,
    action: activity.name,
    label: details.label,
    ...(details.target ? { target: details.target } : {}),
    status: embeddedInvocationStatus(details.status),
    evidence: "embedded",
    ...(details.target ? { inputSummary: details.target } : {}),
    ...(activity.input !== undefined ? { input: activity.input } : {}),
    ...(activity.output !== undefined ? { output: activity.output } : {}),
    outputBlocks: outputBlocksFromToolActivity(
      activity,
      details,
      id,
      sourceIds,
    ),
    // A recorded timeout is evidence, not a guess: surface it as the error
    // line exactly as the legacy detail surface did.
    ...(activity.error || details.timedOut
      ? { error: activity.error ?? "Command timed out." }
      : {}),
    ...(details.command ? { command: details.command } : {}),
    ...(details.exitCode !== undefined ? { exitCode: details.exitCode } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(details.truncated ? { truncated: true } : {}),
  };
}

function runtimeActionName(item: RunActivityItem): string {
  return (
    item.activity?.action ??
    ((item.update.type === "action-started"
      ? item.update.run.activeAction
      : item.update.run.lastAction) ||
      "")
  );
}

function runtimeInput(activity: RunToolActivity): unknown {
  const input: Record<string, unknown> = {};
  const command = activity.commandDetail ?? activity.command;
  if (command) input.command = command;
  if (activity.paths?.length) {
    input.paths = activity.paths;
    input.path = activity.paths[0];
  }
  if (activity.directory) input.workingDirectory = activity.directory;
  return Object.keys(input).length ? input : undefined;
}

export function isRuntimeToolItem(item: RunActivityItem): boolean {
  return (
    item.id.startsWith("tool:") ||
    item.id.startsWith("action:") ||
    item.id.startsWith("return:")
  );
}

function completionEvidence(
  item: RunActivityItem,
): ToolInvocation["completionEvidence"] {
  if (item.status !== "complete") return undefined;
  if (item.activity?.phase === "completed") return "tool-reported";
  if (item.update.type === "action-completed") return "action-returned";
  return undefined;
}

/** Normalize one runtime activity item into the shared invocation model. */
export function runtimeInvocation(
  item: RunActivityItem,
  sources: SourceCollector,
  startedAt?: string,
): ToolInvocation {
  const activity = item.activity;
  const action = runtimeActionName(item);
  const id = activity?.id ?? item.id;
  const extraction: ToolActivity | undefined = activity
    ? {
        id,
        name: action || activity.action,
        status: extractionStatus(item.status),
        ...(runtimeInput(activity) !== undefined
          ? { input: runtimeInput(activity) }
          : {}),
        ...(activity.output !== undefined ? { output: activity.output } : {}),
      }
    : undefined;
  const details = extraction ? toolActivityDetails(extraction) : undefined;
  const sourceIds = sources.add(runtimeWebSearchResults(activity), id);
  const settlement = completionEvidence(item);
  return {
    id,
    action,
    label: item.label,
    ...(item.detail ? { target: item.detail } : {}),
    status: runtimeInvocationStatus(item.status),
    evidence: "runtime",
    ...(activity?.origin ? { origin: activity.origin } : {}),
    ...(activity?.kind ? { kind: activity.kind } : {}),
    ...(activity?.title ? { title: activity.title } : {}),
    ...(activity?.summary ? { summary: activity.summary } : {}),
    ...(item.detail ? { inputSummary: item.detail } : {}),
    ...(extraction?.input !== undefined ? { input: extraction.input } : {}),
    ...(activity?.output !== undefined ? { output: activity.output } : {}),
    outputBlocks:
      extraction && details
        ? outputBlocksFromToolActivity(extraction, details, id, sourceIds)
        : sourceIds.length
          ? [
              {
                type: "sources",
                id: `${id}:sources`,
                sourceIds: [...sourceIds],
              },
            ]
          : [],
    ...(settlement ? { completionEvidence: settlement } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(item.update.run.updatedAt
      ? { updatedAt: item.update.run.updatedAt }
      : {}),
    ...(item.durationMs !== undefined ? { durationMs: item.durationMs } : {}),
    ...(activity?.paths?.length ? { paths: [...new Set(activity.paths)] } : {}),
    ...(activity?.command ? { command: activity.command } : {}),
    ...(activity?.commandDetail
      ? { commandDetail: activity.commandDetail }
      : {}),
    ...(activity?.directory ? { directory: activity.directory } : {}),
    ...(activity?.exitCode !== undefined
      ? { exitCode: activity.exitCode }
      : {}),
  };
}

function runtimeStartTimes(receipt: RunReceipt): Map<string, string> {
  const started = new Map<string, string>();
  for (const update of receipt.events) {
    if (update.type !== "action-started") continue;
    const name = update.activity?.action ?? update.run.activeAction ?? "";
    const id = update.activity?.id
      ? `tool:${update.activity.id}`
      : `action:${update.run.observedActionCount}:${name}`;
    if (!started.has(id)) started.set(id, update.run.updatedAt);
  }
  return started;
}

/** Normalize every runtime tool/action item recorded for one receipt. */
export function runtimeInvocations(
  receipt: RunReceipt | undefined,
  sources: SourceCollector,
): ToolInvocation[] {
  if (!receipt) return [];
  const started = runtimeStartTimes(receipt);
  return runActivityItems(receipt)
    .filter(isRuntimeToolItem)
    .map((item) => runtimeInvocation(item, sources, started.get(item.id)));
}

export interface ReceiptMutationEvidence {
  success: boolean;
  path?: string;
  bytes?: number;
  replacements?: number;
  message?: string;
}

/**
 * One entry in the unified run-activity card timeline. Tool/action invocations
 * share the normalized invocation model; mutation and approval entries are
 * run-level evidence that is not a tool call, so they keep their own honest
 * shape rather than pretending to be invocations.
 */
export type ReceiptActivityEntry =
  | { kind: "invocation"; key: string; invocation: ToolInvocation }
  | {
      kind: "mutation";
      key: string;
      status: "completed" | "failed";
      label: string;
      target: string;
      updatedAt?: string;
      mutation: ReceiptMutationEvidence;
    }
  | {
      kind: "approval";
      key: string;
      status: "waiting" | "completed";
      label: string;
      detail: string;
      updatedAt?: string;
    };

function mutationEvidence(
  item: RunActivityItem,
): ReceiptMutationEvidence | undefined {
  if (item.update.type !== "local-mutation") return undefined;
  const mutation = lastMutation(item.update.run);
  if (!mutation) return undefined;
  const path = mutation.resolvedPath || mutation.requestedPath || undefined;
  return {
    success: mutation.success,
    ...(path ? { path } : {}),
    ...(mutation.bytes !== undefined ? { bytes: mutation.bytes } : {}),
    ...(mutation.replacements !== undefined
      ? { replacements: mutation.replacements }
      : {}),
    ...(mutation.message ? { message: mutation.message } : {}),
  };
}

/**
 * Project one receipt into the unified activity-entry timeline. Entry keys
 * use the stable activity-item identity so rows keep their disclosure state
 * as later events upsert the same step.
 */
export function projectReceiptActivity(receipt: RunReceipt): {
  entries: ReceiptActivityEntry[];
  sources: SourceReference[];
} {
  const sources = createSourceCollector();
  const started = runtimeStartTimes(receipt);
  const entries: ReceiptActivityEntry[] = [];
  for (const item of runActivityItems(receipt)) {
    const updatedAt = item.update.run.updatedAt || undefined;
    if (isRuntimeToolItem(item)) {
      entries.push({
        kind: "invocation",
        key: item.id,
        invocation: runtimeInvocation(item, sources, started.get(item.id)),
      });
      continue;
    }
    const mutation = mutationEvidence(item);
    if (mutation) {
      entries.push({
        kind: "mutation",
        key: item.id,
        status: mutation.success ? "completed" : "failed",
        label: item.label,
        target: item.detail,
        ...(updatedAt ? { updatedAt } : {}),
        mutation,
      });
      continue;
    }
    if (item.update.type === "approvals") {
      entries.push({
        kind: "approval",
        key: item.id,
        status: item.status === "waiting" ? "waiting" : "completed",
        label: item.label,
        detail: item.detail,
        ...(updatedAt ? { updatedAt } : {}),
      });
    }
  }
  return { entries, sources: sources.list() };
}
