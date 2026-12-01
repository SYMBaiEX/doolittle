import {
  isTransientRunUpdate,
  RUN_ACTIVITY_REPLAY_LIMIT,
  type RunUpdateEvent,
} from "@doolittle/contracts/run";

export type Role = "user" | "assistant";

export interface ChatContextMessageCapsule {
  kind: "file" | "diff" | "review" | "brief" | "terminal" | "plan" | "browser";
  path: string;
  source?: string;
}

export interface MemoryMatchSnapshot {
  count: number;
  source: "saved-profile-recall";
}

/**
 * Platform-neutral attachment identity carried by presentation parts. The
 * desktop managed attachment descriptor satisfies this shape; terminal clients
 * can carry the same reference fields without adopting desktop storage types.
 */
export interface AttachmentReference {
  id: string;
  name?: string;
  kind?: string;
  mimeType?: string;
  sizeBytes?: number;
}

/**
 * Input row admitted by the presentation projector. Desktop DisplayMessage is
 * intentionally a structural subtype of this shape rather than a dependency of
 * the shared normalization chain.
 */
export interface PresentationSourceMessage<
  Attachment extends AttachmentReference = AttachmentReference,
> {
  id: string;
  /** Durable turn identity retained when optimistic IDs become history IDs. */
  runId?: string;
  role: Role;
  content: string;
  attachments?: Attachment[];
  createdAt: string;
  pending?: boolean;
  error?: boolean;
  replayGap?: true;
  memoryMatch?: MemoryMatchSnapshot;
  contextCapsule?: ChatContextMessageCapsule;
}

export type ChatPresentationStatus =
  | "streaming"
  | "complete"
  | "stopped"
  | "error"
  | "waiting";

export interface SourceReference {
  id: string;
  title: string;
  url: string;
  excerpt?: string;
  publishDate?: string;
  /** First normalized invocation that carried this source as evidence. */
  invocationId?: string;
}

/**
 * Presentation-owned artifact identity. These fields describe only references
 * a future additive contract may prove; projections must not fabricate them
 * from file paths or output.
 */
export interface ArtifactReference {
  id: string;
  name: string;
  kind?: string;
  mimeType?: string;
  sizeBytes?: number;
  runId?: string;
  index?: number;
}

export type ToolInvocationStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "waiting"
  | "unreported";

export type ToolInvocationOutputBlock =
  | { type: "text"; id: string; text: string; truncated?: boolean }
  | { type: "markdown"; id: string; markdown: string; truncated?: boolean }
  | {
      type: "code";
      id: string;
      code: string;
      language?: string;
      truncated?: boolean;
    }
  | { type: "diff"; id: string; diff: string; truncated?: boolean }
  | { type: "json"; id: string; json: string; truncated?: boolean }
  | {
      type: "console";
      id: string;
      stream: "stdout" | "stderr" | "output";
      text: string;
      truncated?: boolean;
    }
  | { type: "sources"; id: string; sourceIds: string[] }
  | { type: "artifact-ref"; id: string; artifact: ArtifactReference };

/**
 * Normalized evidence for one tool/action invocation. Raw input/output are
 * compatibility evidence for detail surfaces; typed outputBlocks are the
 * conservative presentation projection and must only use formats proven by
 * the source contract or by structural data shape.
 */
export interface ToolInvocation {
  id: string;
  action: string;
  label: string;
  target?: string;
  status: ToolInvocationStatus;
  evidence: "embedded" | "runtime";
  origin?: "delegated";
  kind?: string;
  title?: string;
  summary?: string;
  inputSummary?: string;
  input?: unknown;
  output?: unknown;
  outputBlocks: ToolInvocationOutputBlock[];
  error?: string;
  /**
   * How a completed runtime invocation's settlement was observed: the tool
   * activity itself reported completion, or only the action return event was
   * seen. Embedded evidence always carries the tool-reported result, so the
   * field stays absent there.
   */
  completionEvidence?: "tool-reported" | "action-returned";
  startedAt?: string;
  updatedAt?: string;
  durationMs?: number;
  paths?: string[];
  command?: string;
  commandDetail?: string;
  directory?: string;
  exitCode?: number | null;
  truncated?: boolean;
}

export type ChatPresentationPart<
  Attachment extends AttachmentReference = AttachmentReference,
> =
  | { type: "text"; id: string; markdown: string; streaming?: boolean }
  | {
      type: "reasoning";
      id: string;
      status: "streaming" | "complete" | "unavailable";
      text?: string;
    }
  | { type: "tool-invocation"; id: string; invocation: ToolInvocation }
  | { type: "citation"; id: string; sourceIds: string[]; label?: string }
  | { type: "artifact"; id: string; artifact: ArtifactReference }
  | { type: "attachment"; id: string; attachment: Attachment }
  | {
      type: "notice";
      id: string;
      tone: "info" | "warning" | "error";
      text: string;
    };

/**
 * Platform-neutral projection of one chat turn. `legacyContent` remains the
 * authoritative durable/plain-text representation for copy, search, and
 * fallback while richer evidence is normalized ephemerally from run receipts.
 */
export interface ChatPresentationMessage<
  Attachment extends AttachmentReference = AttachmentReference,
> {
  id: string;
  runId?: string;
  role: Role;
  createdAt: string;
  status: ChatPresentationStatus;
  parts: ChatPresentationPart<Attachment>[];
  attachments: Attachment[];
  contextCapsule?: ChatContextMessageCapsule;
  memoryMatch?: MemoryMatchSnapshot;
  sources?: SourceReference[];
  legacyContent: string;
}

/**
 * Normalized receipt for the contracts run-update stream. Clients with extra
 * routing metadata may specialize the update type, but this package never
 * depends on a platform-specific update envelope.
 */
export interface RunReceipt<Update extends RunUpdateEvent = RunUpdateEvent> {
  latest: Update;
  events: Update[];
}

export type RunReceiptStore<Update extends RunUpdateEvent = RunUpdateEvent> =
  Record<string, RunReceipt<Update>>;

export function fileName(value: string): string {
  return value.split(/[/\\]+/u).pop() || "local workspace";
}

export function attachmentSize(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${Math.ceil(sizeBytes / 1024)} KB`;
  return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`;
}

export function isRunUpdateEvent(value: unknown): value is RunUpdateEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const update = value as Partial<RunUpdateEvent>;
  return (
    typeof update.type === "string" &&
    typeof update.sessionId === "string" &&
    Boolean(
      update.run &&
        typeof update.run === "object" &&
        typeof update.run.runId === "string" &&
        Array.isArray(update.run.localMutations) &&
        typeof update.run.status === "string",
    )
  );
}

export function runEventKey(update: RunUpdateEvent): string {
  const mutation = update.run.localMutations.at(-1);
  return JSON.stringify([
    update.type,
    update.run.observedActionCount,
    update.run.activeAction,
    update.run.lastAction,
    update.run.statusDetail,
    update.run.pendingApprovals,
    update.run.degraded?.since,
    update.run.degraded?.detectedAt,
    mutation?.recordedAt,
    update.run.walletActivities?.at(-1)?.id,
    update.activity,
    update.type === "action-completed" && update.activity && !update.activity.id
      ? update.run.updatedAt
      : undefined,
  ]);
}

/** Preserve activity details while high-frequency stream and liveness updates pass. */
export function retainRunEvents<Update extends RunUpdateEvent>(
  events: Update[],
): Update[] {
  return events
    .filter((update) => !isTransientRunUpdate(update.type))
    .slice(-RUN_ACTIVITY_REPLAY_LIMIT);
}

/** Rebuild the compact activity timeline retained for a completed run. */
export function historicalRunReceipt(
  run: unknown,
  persistedUpdates: unknown,
): RunReceipt | null {
  if (!run || typeof run !== "object" || Array.isArray(run)) return null;
  const candidate = run as Partial<RunUpdateEvent["run"]>;
  const status = candidate.status;
  const type: RunUpdateEvent["type"] | null =
    status === "complete"
      ? "completed"
      : status === "cancelled"
        ? "cancelled"
        : status === "error"
          ? "error"
          : null;
  if (!type || typeof candidate.sessionId !== "string") return null;

  const terminal: RunUpdateEvent = {
    type,
    sessionId: candidate.sessionId,
    run: candidate as RunUpdateEvent["run"],
  };
  if (!isRunUpdateEvent(terminal)) return null;

  const seen = new Set<string>();
  const events = (Array.isArray(persistedUpdates) ? persistedUpdates : [])
    .filter(isRunUpdateEvent)
    .filter(
      (update) =>
        update.sessionId === terminal.sessionId &&
        update.run.runId === terminal.run.runId,
    )
    .filter((update) => {
      const key = runEventKey(update);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const terminalKey = runEventKey(terminal);
  if (!seen.has(terminalKey)) events.push(terminal);
  return { latest: terminal, events: retainRunEvents(events) };
}

export function runActionLabel(action: string | null | undefined): string {
  if (!action) return "";
  const known: Record<string, string> = {
    CREATE_DIRECTORY: "Creating folder",
    DOOLITTLE_CODING: "Working on code",
    DOOLITTLE_REPOSITORY: "Checking repository",
    DOOLITTLE_WORKSPACE: "Inspecting workspace",
    GENERATE_MEDIA: "Generating media",
    PATCH_FILE: "Editing file",
    READ_FILE: "Reading file",
    SEARCH_FILES: "Searching files",
    SHELL: "Running command",
    TASKS_SPAWN_AGENT: "Delegating work",
    TERMINAL_SHELL: "Running command",
    WRITE_FILE: "Writing file",
  };
  return (
    known[action] ||
    action
      .toLowerCase()
      .replace(/_/gu, " ")
      .replace(/^\p{L}/u, (value) => value.toUpperCase())
  );
}
