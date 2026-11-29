import {
  ChevronRight,
  FileDiff,
  FilePenLine,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { formatToolPayload } from "../components/message-output";
import { toolActionLabel } from "../components/tool-activity-details";
import { UiIcon } from "../components/UiIcon";
import { displayTimestamp } from "../lib";
import {
  ActivityCardRow,
  ActivityStatusMark,
  InvocationDetail,
  invocationHasDetails,
  invocationKindIcon,
  invocationStateLabel,
  MutationDetail,
} from "./activity-card";
import {
  projectReceiptActivity,
  type ReceiptActivityEntry,
} from "./invocation-projection";
import type { RunReceipt } from "./models";
import {
  type ActivityStatus,
  ended,
  formatCount,
  formatRunElapsed,
  runDegradedInactivity,
  runIsStalled,
  runReceiptState,
} from "./run-activity";
import "./chat-activity.css";

function entryStateText(entry: ReceiptActivityEntry): string {
  if (entry.kind === "invocation")
    return invocationStateLabel(entry.invocation);
  if (entry.kind === "mutation")
    return entry.status === "failed" ? "Failed" : "Recorded";
  return entry.status === "waiting" ? "Waiting" : "Recorded";
}

function ReceiptStep({
  entry,
  detailId,
  selected,
  onToggle,
  sources,
}: {
  entry: ReceiptActivityEntry;
  detailId: string;
  selected: boolean;
  onToggle: () => void;
  sources: ReturnType<typeof projectReceiptActivity>["sources"];
}) {
  if (entry.kind === "invocation") {
    const { invocation } = entry;
    const copyText =
      invocation.output !== undefined
        ? formatToolPayload(invocation.output)
        : undefined;
    return (
      <ActivityCardRow
        copyOutput={{
          text:
            copyText !== undefined && copyText !== "" ? copyText : undefined,
        }}
        detailId={detailId}
        durationMs={invocation.durationMs}
        expandable={invocationHasDetails(invocation)}
        kindIcon={invocationKindIcon(invocation)}
        label={invocation.label}
        onToggle={onToggle}
        origin={invocation.origin}
        renderDetail={() => (
          <InvocationDetail invocation={invocation} sources={sources} />
        )}
        selected={selected}
        stateText={entryStateText(entry)}
        status={invocation.status}
        {...(invocation.target ? { target: invocation.target } : {})}
      />
    );
  }
  if (entry.kind === "mutation") {
    return (
      <ActivityCardRow
        detailId={detailId}
        expandable
        label={entry.label}
        onToggle={onToggle}
        renderDetail={() => (
          <MutationDetail
            mutation={entry.mutation}
            updatedAt={entry.updatedAt}
          />
        )}
        selected={selected}
        stateText={entryStateText(entry)}
        status={entry.status}
        {...(entry.target ? { target: entry.target } : {})}
      />
    );
  }
  return (
    <ActivityCardRow
      detailId={detailId}
      expandable={false}
      label={entry.label}
      selected={false}
      stateText={entryStateText(entry)}
      status={entry.status}
      {...(entry.detail ? { target: entry.detail } : {})}
    />
  );
}

export function RunReceiptView({
  botName,
  pending,
  progress,
  receipt,
  retryDisabled = false,
  onRetry,
  onViewChanges,
}: {
  botName?: string;
  pending: boolean;
  progress?: string;
  receipt: RunReceipt;
  retryDisabled?: boolean;
  onRetry?: () => void;
  onViewChanges?: () => void;
}) {
  const id = useId();
  const state = runReceiptState(receipt);
  const { entries, sources } = useMemo(
    () => projectReceiptActivity(receipt),
    [receipt],
  );
  const [expanded, setExpanded] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const { run } = receipt.latest;
  const terminal = ended(receipt.latest);
  const [clock, setClock] = useState(Date.now);

  useEffect(() => {
    if (!pending || terminal) return;
    const interval = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [pending, terminal]);

  const stalled = runIsStalled(receipt, clock, pending);
  const degraded = runDegradedInactivity(receipt, clock);
  const startedAtMs = Date.parse(run.startedAt);
  const endedAtMs = Date.parse(run.endedAt ?? run.updatedAt);
  const elapsedLabel =
    Number.isFinite(startedAtMs) && (pending || terminal)
      ? formatRunElapsed(
          Math.max(
            0,
            (terminal && Number.isFinite(endedAtMs) ? endedAtMs : clock) -
              startedAtMs,
          ),
        )
      : undefined;
  const changedFiles = Array.from(
    new Set(
      (run.localMutations ?? [])
        .filter((mutation) => mutation.success)
        .map((mutation) => mutation.resolvedPath || mutation.requestedPath)
        .filter((path): path is string => Boolean(path)),
    ),
  );
  const failedChanges = (run.localMutations ?? []).filter(
    (mutation) => !mutation.success,
  ).length;
  const cancelled = state.statusLabel === "cancelled";
  const recoverable = state.tone === "bad" || cancelled;
  const summary = cancelled
    ? "Stopped by operator."
    : run.errorMessage?.includes("REQUESTED_LOCAL_MUTATION")
      ? "No file changes were verified. The agent stopped before returning a final answer."
      : run.errorMessage ||
        (recoverable
          ? run.statusDetail || "The run ended before it could finish."
          : "");
  const activeStep = useMemo(() => {
    const invocationEntries = entries.filter(
      (entry): entry is Extract<ReceiptActivityEntry, { kind: "invocation" }> =>
        entry.kind === "invocation",
    );
    return invocationEntries
      .filter((entry) => entry.invocation.status === "running")
      .at(-1);
  }, [entries]);
  const activeTarget = activeStep?.invocation.target ?? "";
  const reportedProgress = pending && !terminal ? progress?.trim() : undefined;
  const liveProgress = reportedProgress?.replace(/\s+/gu, " ");
  const currentActivity = terminal
    ? changedFiles.length > 0
      ? `Changed ${formatCount(changedFiles.length, "file")}`
      : ""
    : run.pendingApprovals > 0
      ? `${formatCount(run.pendingApprovals, "decision")} pending`
      : degraded?.label ||
        activeTarget ||
        activeStep?.invocation.label ||
        toolActionLabel(run.activeAction ?? "") ||
        liveProgress ||
        run.statusDetail ||
        (stalled ? "Waiting for the next update" : "");
  const status: ActivityStatus =
    state.tone === "bad"
      ? "failed"
      : cancelled
        ? "cancelled"
        : state.tone === "good"
          ? "complete"
          : state.statusLabel === "queued"
            ? "queued"
            : state.tone === "warn" || stalled || degraded
              ? "waiting"
              : "running";
  const runLabel = degraded
    ? "Still running"
    : stalled
      ? "Waiting for an update"
      : activeStep && state.statusLabel === "working"
        ? activeStep.invocation.label
        : botName && state.label === "Working"
          ? `${botName} is working`
          : state.label;
  const displayActivity = currentActivity === runLabel ? "" : currentActivity;
  const showProgress =
    Boolean(liveProgress && liveProgress !== displayActivity) &&
    (run.pendingApprovals > 0 || !activeStep);

  return (
    <section
      aria-label="Run receipt"
      className="chat-activity chat-run-receipt"
      data-pending={pending ? "true" : "false"}
      data-degraded={degraded ? "true" : undefined}
      data-stalled={stalled ? "true" : undefined}
      data-tone={state.tone}
    >
      <span className="sr-only" role="status">
        {[runLabel, displayActivity, showProgress ? liveProgress : undefined]
          .filter(Boolean)
          .join(". ")}
      </span>
      <button
        aria-controls={`${id}-receipt`}
        aria-expanded={expanded}
        aria-label={runLabel}
        className="chat-activity-trigger"
        onClick={() => setExpanded(!expanded)}
        type="button"
      >
        <ActivityStatusMark
          status={status === "complete" ? "completed" : status}
        />
        <span className="chat-activity-title">
          <strong>{runLabel}</strong>
          {displayActivity ? (
            <small title={displayActivity}>{displayActivity}</small>
          ) : null}
          {elapsedLabel ? (
            <small title={displayTimestamp(run.startedAt)}>
              {elapsedLabel}
            </small>
          ) : null}
        </span>
        <UiIcon
          className="chat-activity-chevron"
          icon={ChevronRight}
          size="xs"
        />
      </button>
      {terminal && changedFiles.length > 0 && onViewChanges ? (
        <button
          className="chat-activity-copy"
          onClick={onViewChanges}
          type="button"
        >
          <UiIcon icon={FileDiff} size="xs" />
          View changes
        </button>
      ) : null}
      {recoverable ? (
        <div
          className="chat-activity-warning chat-activity-recovery"
          data-tone={state.tone}
        >
          <span>{summary}</span>
          {onRetry ? (
            <button
              aria-label="Retry this response in a new branch"
              className="chat-activity-copy"
              disabled={retryDisabled}
              onClick={onRetry}
              type="button"
            >
              <UiIcon icon={RotateCcw} size="xs" />
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
      <div
        className="chat-activity-panel"
        hidden={!expanded}
        id={`${id}-receipt`}
      >
        {expanded ? (
          <>
            {degraded ? (
              <p className="chat-activity-note chat-activity-degraded">
                The run is still active. Long generations can be quiet; this
                notice clears when meaningful activity resumes.
              </p>
            ) : null}
            {showProgress ? (
              <p className="chat-activity-note chat-activity-progress">
                {liveProgress}
              </p>
            ) : null}
            {entries.length ? (
              <ol aria-label="Run steps" className="chat-activity-list">
                {entries.map((entry) => (
                  <ReceiptStep
                    detailId={`${id}-step-${entry.key.replace(/[^a-zA-Z0-9_-]/gu, "-")}`}
                    entry={entry}
                    key={entry.key}
                    onToggle={() =>
                      setSelectedId(
                        selectedId === entry.key ? undefined : entry.key,
                      )
                    }
                    selected={selectedId === entry.key}
                    sources={sources}
                  />
                ))}
              </ol>
            ) : !changedFiles.length && !recoverable ? (
              <p className="chat-activity-note chat-activity-empty">
                {terminal
                  ? "No tool steps were recorded."
                  : "Tool steps will appear here as the run proceeds."}
              </p>
            ) : null}
            {changedFiles.length ? (
              <section
                aria-label="Changed files"
                className="chat-activity-files"
              >
                <strong>
                  Changed {formatCount(changedFiles.length, "file")}
                </strong>
                {onViewChanges ? (
                  <button
                    className="chat-activity-copy"
                    onClick={onViewChanges}
                    type="button"
                  >
                    <UiIcon icon={FileDiff} size="xs" />
                    View changes
                  </button>
                ) : null}
                <ul>
                  {changedFiles.map((path) => (
                    <li className="chat-activity-path" key={path}>
                      <UiIcon icon={FilePenLine} size="xs" />
                      <code title={path}>
                        <span aria-hidden="true">
                          {path
                            .split(/[/\\]+/u)
                            .filter(Boolean)
                            .slice(-3)
                            .join("/")}
                        </span>
                        <span className="sr-only">{path}</span>
                      </code>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {failedChanges > 0 ? (
              <p className="chat-activity-warning" data-tone="warn">
                <UiIcon icon={TriangleAlert} size="xs" />
                {formatCount(failedChanges, "failed file operation")}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
