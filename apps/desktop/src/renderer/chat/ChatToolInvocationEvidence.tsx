import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { formatToolPayload } from "../components/message-output";
import { UiIcon } from "../components/UiIcon";
import {
  ActivityCardRow,
  activityCardStatusIcons,
  InvocationDetail,
  invocationHasDetails,
  invocationKindIcon,
  invocationStateLabel,
} from "./activity-card";
import type { SourceReference, ToolInvocation } from "./models";

function invocationKey(invocation: ToolInvocation): string {
  return `${invocation.evidence}:${invocation.id}`;
}

function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Concise evidence-based aggregate for the collapsed group row. Live runs keep
 * the honest current-action label; settled groups summarize what the evidence
 * actually contains instead of a bare "Completed".
 */
export function invocationGroupSummary(
  invocations: readonly ToolInvocation[],
  pending: boolean,
): { status: "failed" | "running" | "completed"; label: string } {
  const total = invocations.length;
  const failed = invocations.filter(
    (invocation) => invocation.status === "failed",
  ).length;
  const active = invocations.some(
    (invocation) =>
      invocation.status === "running" ||
      invocation.status === "queued" ||
      invocation.status === "waiting",
  );
  const last = invocations.at(-1);
  if (failed) {
    return {
      status: "failed",
      label:
        total > failed
          ? `${failed} of ${countLabel(total, "step")} failed`
          : `${failed} failed`,
    };
  }
  if (active || pending) {
    return { status: "running", label: last?.label ?? "Running" };
  }
  const allCompleted = invocations.every(
    (invocation) => invocation.status === "completed",
  );
  if (allCompleted) {
    return {
      status: "completed",
      label: total > 1 ? `${countLabel(total, "step")} completed` : "Completed",
    };
  }
  // Mixed settled outcomes (cancelled/unreported steps) claim nothing beyond
  // the recorded count.
  return { status: "completed", label: countLabel(total, "step") };
}

/**
 * Progressive-disclosure shell for normalized invocation parts. Row chrome and
 * detail rendering live in the shared activity card system; this component
 * owns only grouping, ordering, and aggregate status. Failed steps are
 * pre-expanded when the group first opens so errors surface without auditing
 * every row; an explicit collapse is never overridden.
 */
export function ToolInvocationEvidence({
  invocations,
  pending,
  sources,
}: {
  invocations: readonly ToolInvocation[];
  pending: boolean;
  sources: readonly SourceReference[] | undefined;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  // undefined: untouched (error-first preselection applies); null: the user
  // explicitly collapsed a row; string: the user's chosen row.
  const [selection, setSelection] = useState<string | null | undefined>();
  const summary = invocationGroupSummary(invocations, pending);
  const firstFailedKey = invocations
    .filter((invocation) => invocation.status === "failed")
    .map(invocationKey)
    .at(0);
  const selectedKey =
    selection === undefined ? firstFailedKey : (selection ?? undefined);
  const last = invocations.at(-1);
  if (!last) return null;

  return (
    <div
      className="chat-activity"
      data-tool-group="true"
      data-tool-status={summary.status}
    >
      <button
        aria-controls={`${id}-activity`}
        aria-describedby={`${id}-state`}
        aria-expanded={expanded}
        aria-label="Tool activity"
        className="chat-activity-trigger"
        onClick={() => setExpanded(!expanded)}
        type="button"
      >
        <span
          aria-hidden="true"
          className="chat-activity-mark"
          data-status={summary.status}
        >
          <UiIcon icon={activityCardStatusIcons[summary.status]} size="xs" />
        </span>
        <span className="chat-activity-title">
          <strong>Tool activity</strong>
          <small>{summary.label}</small>
        </span>
        <span className="sr-only" id={`${id}-state`}>
          {summary.status === "running"
            ? `Running. ${summary.label}`
            : summary.label}
        </span>
        <UiIcon
          className="chat-activity-chevron"
          icon={ChevronRight}
          size="xs"
        />
      </button>
      <div
        className="chat-activity-panel"
        hidden={!expanded}
        id={`${id}-activity`}
      >
        {expanded ? (
          <ol aria-label="Tool steps" className="chat-activity-list">
            {invocations.map((invocation) => {
              const key = invocationKey(invocation);
              const selected = key === selectedKey;
              const detailId = `${id}-${key.replace(/[^a-zA-Z0-9_-]/gu, "-")}`;
              const copyText =
                invocation.output !== undefined
                  ? formatToolPayload(invocation.output)
                  : undefined;
              return (
                <ActivityCardRow
                  copyOutput={{
                    text:
                      copyText !== undefined && copyText !== ""
                        ? copyText
                        : undefined,
                  }}
                  detailId={detailId}
                  durationMs={invocation.durationMs}
                  expandable={invocationHasDetails(invocation)}
                  key={key}
                  kindIcon={invocationKindIcon(invocation)}
                  label={invocation.label}
                  onToggle={() => setSelection(selected ? null : key)}
                  origin={invocation.origin}
                  renderDetail={() => (
                    <InvocationDetail
                      invocation={invocation}
                      sources={sources}
                    />
                  )}
                  selected={selected}
                  stateText={invocationStateLabel(invocation)}
                  status={invocation.status}
                  {...(invocation.target ? { target: invocation.target } : {})}
                />
              );
            })}
          </ol>
        ) : null}
      </div>
    </div>
  );
}
