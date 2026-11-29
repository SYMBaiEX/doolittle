import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { UiIcon } from "../components/UiIcon";
import {
  ActivityCardRow,
  activityCardStatusIcons,
  InvocationDetail,
  invocationHasDetails,
  invocationStateLabel,
} from "./activity-card";
import type { SourceReference, ToolInvocation } from "./models";

function invocationKey(invocation: ToolInvocation): string {
  return `${invocation.evidence}:${invocation.id}`;
}

/**
 * Progressive-disclosure shell for normalized invocation parts. Row chrome and
 * detail rendering live in the shared activity card system; this component
 * owns only grouping, ordering, and aggregate status.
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
  const [selectedKey, setSelectedKey] = useState<string>();
  const failed = invocations.filter(
    (invocation) => invocation.status === "failed",
  ).length;
  const active = invocations.some(
    (invocation) =>
      invocation.status === "running" || invocation.status === "queued",
  );
  const status = failed
    ? "failed"
    : active || pending
      ? "running"
      : "completed";
  const label = failed
    ? `${failed} failed`
    : active || pending
      ? "Running"
      : "Completed";
  const last = invocations.at(-1);
  if (!last) return null;

  return (
    <div
      className="chat-activity"
      data-tool-group="true"
      data-tool-status={status}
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
          data-status={status}
        >
          <UiIcon icon={activityCardStatusIcons[status]} size="xs" />
        </span>
        <span className="chat-activity-title">
          <strong>Tool activity</strong>
          <small>{pending ? last.label : label}</small>
        </span>
        <span className="sr-only" id={`${id}-state`}>
          {pending ? `${label}. ${last.label}` : label}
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
              return (
                <ActivityCardRow
                  detailId={detailId}
                  durationMs={invocation.durationMs}
                  expandable={invocationHasDetails(invocation)}
                  key={key}
                  label={invocation.label}
                  onToggle={() => setSelectedKey(selected ? undefined : key)}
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
