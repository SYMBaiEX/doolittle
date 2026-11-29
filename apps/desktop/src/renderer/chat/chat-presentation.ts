import {
  markdownCodeFences,
  parseAgentMessage,
  type ToolActivity,
} from "../components/message-output";
import {
  createSourceCollector,
  embeddedInvocation,
  runtimeInvocations,
} from "./invocation-projection";
import type {
  ChatPresentationMessage,
  ChatPresentationPart,
  ChatPresentationStatus,
  DisplayMessage,
  RunReceipt,
  RunReceiptStore,
} from "./models";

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
