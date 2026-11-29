import type { RunToolActivity } from "@doolittle/contracts/run";
import {
  formatToolPayload,
  markdownCodeFences,
  parseAgentMessage,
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
  ChatPresentationMessage,
  ChatPresentationPart,
  ChatPresentationStatus,
  DisplayMessage,
  RunReceipt,
  RunReceiptStore,
  SourceReference,
  ToolInvocation,
  ToolInvocationOutputBlock,
  ToolInvocationStatus,
} from "./models";
import { type RunActivityItem, runActivityItems } from "./run-activity";

const FAILURE_BOILERPLATE = [
  /Something went wrong while I was working on that\.?/giu,
  /Please try again,? and I(?:'|’)ll pick it back up\.?/giu,
  /Please try again,? and I(?:'|’)ll take another pass\.?/giu,
  /Response interrupted(?::[^\n]+)?\.?/giu,
  /Retry to continue\.?/giu,
];

const UNFINISHED_MUTATION_FAILURE =
  /I stopped before completing the requested workspace change\. No verified local mutation receipt was recorded \([^)]*\), so this turn was not marked complete\.?/giu;

/**
 * Keep the receipt-aware failure cleanup aligned with the current transcript
 * while the part model is introduced. Round 34C can make this the single
 * implementation when the shell starts consuming presentation parts.
 */
function contentAfterReceipt(
  message: DisplayMessage,
  receipt?: RunReceipt,
): string {
  if (message.role === "user") return message.content;
  const hasMutationFailure = UNFINISHED_MUTATION_FAILURE.test(message.content);
  UNFINISHED_MUTATION_FAILURE.lastIndex = 0;
  let content = message.content;
  if (
    !message.error &&
    !hasMutationFailure &&
    receipt?.latest.run.status !== "error"
  )
    return content;
  const fences = markdownCodeFences(content);
  let fence = fences.next().value;
  let offset = 0;
  content = content
    .split("\n")
    .map((line) => {
      const start = offset;
      offset += line.length + 1;
      while (fence && fence.end <= start) fence = fences.next().value;
      // Failure phrases can also appear in literal code or quoted test fixtures.
      if ((fence && fence.start <= start) || /^(?: {4}|\t)/u.test(line))
        return line;
      let cleaned = line.replace(
        UNFINISHED_MUTATION_FAILURE,
        "No verified file change was completed.",
      );
      if (receipt?.latest.run.errorMessage) {
        cleaned = cleaned.replace(receipt.latest.run.errorMessage, "");
      }
      if (receipt)
        cleaned = cleaned.replace("No verified file change was completed.", "");
      for (const pattern of FAILURE_BOILERPLATE)
        cleaned = cleaned.replace(pattern, "");
      return cleaned;
    })
    .join("\n");
  return content
    .replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/gu, "")
    .replace(/^[ \t]{1,3}(?=\S)|[ \t]+$/gu, "");
}

function presentationStatus(
  message: DisplayMessage,
  receipt?: RunReceipt,
): ChatPresentationStatus {
  if (message.role === "assistant") {
    if (receipt?.latest.run.status === "cancelled") return "stopped";
    if (message.error || receipt?.latest.run.status === "error") return "error";
    if (receipt && receipt.latest.run.pendingApprovals > 0) return "waiting";
  }
  return message.pending ? "streaming" : "complete";
}

/** Resolve the durable run identity without treating every user row as evidence. */
export function chatPresentationRunId(
  message: DisplayMessage,
): string | undefined {
  if (message.runId) return message.runId;
  if (message.role === "assistant" && message.id.startsWith("assistant:")) {
    return message.id.slice("assistant:".length);
  }
  return undefined;
}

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
    default:
      return "queued";
  }
}

function extractionStatus(
  status: RunActivityItem["status"],
): ToolActivityStatus {
  if (status === "failed" || status === "cancelled") return "error";
  if (status === "running" || status === "queued") return "running";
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
function outputBlocksFromToolActivity(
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

function createSourceCollector() {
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

type SourceCollector = ReturnType<typeof createSourceCollector>;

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

function embeddedInvocation(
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
    ...(activity.error ? { error: activity.error } : {}),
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

function isRuntimeToolItem(item: RunActivityItem): boolean {
  return (
    item.id.startsWith("tool:") ||
    item.id.startsWith("action:") ||
    item.id.startsWith("return:")
  );
}

function runtimeInvocation(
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

function runtimeInvocations(
  receipt: RunReceipt | undefined,
  sources: SourceCollector,
): ToolInvocation[] {
  if (!receipt) return [];
  const started = runtimeStartTimes(receipt);
  return runActivityItems(receipt)
    .filter(isRuntimeToolItem)
    .map((item) => runtimeInvocation(item, sources, started.get(item.id)));
}

function selectEmbeddedActivities(
  embedded: readonly ToolActivity[],
  receipt: RunReceipt | undefined,
): ToolActivity[] {
  if (!receipt) return [...embedded];
  // This is the current transcript compatibility rule: once structured runtime
  // activity exists, embedded legacy events for the same turn are suppressed
  // rather than rendered as a second copy of the same evidence. Runtime action
  // rows without RunToolActivity do not suppress embedded evidence: dropping
  // those rows would lose the only recorded input/output for older events.
  if (receipt.events.some((event) => event.activity)) return [];
  return [...embedded];
}

function evaluationNotice(
  parts: ChatPresentationPart[],
  steps: {
    continued: number;
    failed: number;
    finished: number;
  },
): void {
  if (!steps.failed) return;
  const facts = [
    steps.continued
      ? `${steps.continued} continuation${steps.continued === 1 ? "" : "s"}`
      : "",
    steps.finished
      ? `${steps.finished} completion signal${steps.finished === 1 ? "" : "s"}`
      : "",
    `${steps.failed} evaluation failure${steps.failed === 1 ? "" : "s"}`,
  ].filter(Boolean);
  parts.push({
    type: "notice",
    id: "notice:run-diagnostics",
    tone: "warning",
    text: `Run diagnostics recorded ${facts.join(", ")}.`,
  });
}

/**
 * Derive the ephemeral presentation projection for one existing display row.
 * No durable transcript/storage shape is changed: `legacyContent` is always
 * the original plain text, while run evidence is normalized only in memory.
 */
export function presentChatMessage(
  message: DisplayMessage,
  receipt?: RunReceipt,
): ChatPresentationMessage {
  const assistant = message.role === "assistant";
  const runEvidence = assistant ? receipt : undefined;
  const visibleContent = contentAfterReceipt(message, runEvidence);
  const parsed = assistant
    ? parseAgentMessage(visibleContent)
    : {
        text: visibleContent,
        tools: [],
        steps: { continued: 0, failed: 0, finished: 0 },
      };
  const sources = createSourceCollector();
  const runtime = assistant ? runtimeInvocations(runEvidence, sources) : [];
  const embedded = assistant
    ? selectEmbeddedActivities(parsed.tools, runEvidence).map((activity) =>
        embeddedInvocation(activity, sources),
      )
    : [];
  const invocations = [...runtime, ...embedded];
  const parts: ChatPresentationPart[] = [];

  // Current evidence has no trustworthy clock or part cursor linking prose and
  // tool events, so round 34 uses the existing transcript-compatible order:
  // replay notice, answer text, evidence, diagnostics/error notices, attachments.
  if (message.replayGap) {
    parts.push({
      type: "notice",
      id: "notice:replay-gap",
      tone: "warning",
      text: "Some earlier response updates expired.",
    });
  }
  parts.push({
    type: "text",
    id: assistant ? "assistant-text" : "user-text",
    markdown: parsed.text,
    ...(message.pending ? { streaming: true } : {}),
  });
  for (const invocation of invocations) {
    parts.push({
      type: "tool-invocation",
      id: `tool:${invocation.evidence}:${invocation.id}`,
      invocation,
    });
  }
  evaluationNotice(parts, parsed.steps);

  const status = presentationStatus(message, runEvidence);
  if (status === "error") {
    parts.push({
      type: "notice",
      id: "notice:message-error",
      tone: "error",
      text:
        runEvidence?.latest.run.errorMessage ||
        "Response could not be completed.",
    });
  }

  const attachments = message.attachments ?? [];
  for (const attachment of attachments) {
    parts.push({
      type: "attachment",
      id: `attachment:${attachment.id}`,
      attachment,
    });
  }

  const sourceList = sources.list();
  return {
    id: message.id,
    ...(runEvidence?.latest.run.runId || chatPresentationRunId(message)
      ? {
          runId:
            runEvidence?.latest.run.runId ?? chatPresentationRunId(message),
        }
      : {}),
    role: message.role,
    createdAt: message.createdAt,
    status,
    parts,
    attachments,
    ...(message.contextCapsule
      ? { contextCapsule: message.contextCapsule }
      : {}),
    ...(message.memoryMatch ? { memoryMatch: message.memoryMatch } : {}),
    ...(sourceList.length ? { sources: sourceList } : {}),
    legacyContent: message.content,
  };
}

function receiptForMessage(
  message: DisplayMessage,
  runReceipts: RunReceiptStore,
): RunReceipt | undefined {
  const runId = chatPresentationRunId(message);
  return message.role === "assistant" && runId ? runReceipts[runId] : undefined;
}

/** Join existing display rows with currently available run receipts by run identity. */
export function presentChatMessages(
  messages: readonly DisplayMessage[],
  runReceipts: RunReceiptStore,
): ChatPresentationMessage[] {
  return messages.map((message) =>
    presentChatMessage(message, receiptForMessage(message, runReceipts)),
  );
}

/**
 * Message and receipt objects are immutable in the desktop stores. Reuse their
 * identities so high-frequency run liveness updates only reproject rows whose
 * message or receipt actually changed instead of reparsing the whole transcript.
 */
export function createChatPresentationProjector() {
  const cache = new WeakMap<
    DisplayMessage,
    {
      receipt: RunReceipt | undefined;
      presentation: ChatPresentationMessage;
    }
  >();
  return function projectChatPresentationMessages(
    messages: readonly DisplayMessage[],
    runReceipts: RunReceiptStore,
  ): ChatPresentationMessage[] {
    return messages.map((message) => {
      const receipt = receiptForMessage(message, runReceipts);
      const cached = cache.get(message);
      if (cached && cached.receipt === receipt) return cached.presentation;
      const presentation = presentChatMessage(message, receipt);
      cache.set(message, { receipt, presentation });
      return presentation;
    });
  };
}
