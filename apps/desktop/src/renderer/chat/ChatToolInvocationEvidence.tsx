import {
  Check,
  ChevronRight,
  Clock3,
  FileText,
  LoaderCircle,
  Minus,
  TriangleAlert,
} from "lucide-react";
import { useId, useState } from "react";
import { formatToolPayload } from "../components/message-output";
import { ToolOutputBlocks } from "../components/tool-output-blocks";
import { ToolPayload } from "../components/tool-payload";
import { UiIcon } from "../components/UiIcon";
import { displayTimestamp } from "../lib";
import type {
  SourceReference,
  ToolInvocation,
  ToolInvocationStatus,
} from "./models";
import { formatRunElapsed } from "./run-activity";

const statusIcons: Record<ToolInvocationStatus, typeof Check> = {
  queued: Clock3,
  running: LoaderCircle,
  completed: Check,
  failed: TriangleAlert,
  cancelled: Minus,
  unreported: Minus,
};

function invocationKey(invocation: ToolInvocation): string {
  return `${invocation.evidence}:${invocation.id}`;
}

function stateLabel(invocation: ToolInvocation): string {
  if (typeof invocation.exitCode === "number") {
    return `${invocation.status === "failed" ? "Failed · " : ""}Exit ${invocation.exitCode}`;
  }
  switch (invocation.status) {
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Stopped";
    case "unreported":
      return "Result unavailable";
    case "running":
      return "Running";
    default:
      return "Queued";
  }
}

function hasDetails(invocation: ToolInvocation): boolean {
  return Boolean(
    invocation.summary ||
      invocation.error ||
      invocation.command ||
      invocation.commandDetail ||
      invocation.directory ||
      invocation.paths?.length ||
      invocation.outputBlocks.length ||
      invocation.input !== undefined ||
      invocation.output !== undefined,
  );
}

function InvocationDetail({
  invocation,
  sources,
}: {
  invocation: ToolInvocation;
  sources: readonly SourceReference[] | undefined;
}) {
  const command = invocation.commandDetail ?? invocation.command;
  const input =
    invocation.input !== undefined ? formatToolPayload(invocation.input) : "";
  const output =
    invocation.output !== undefined ? formatToolPayload(invocation.output) : "";
  const paths = invocation.paths ? [...new Set(invocation.paths)] : [];
  return (
    <>
      {invocation.error ? (
        <p className="chat-activity-warning" data-tone="bad">
          <UiIcon icon={TriangleAlert} size="sm" />
          <span>{invocation.error}</span>
        </p>
      ) : null}
      <dl className="chat-activity-facts">
        {invocation.origin === "delegated" ? (
          <div>
            <dt>Source</dt>
            <dd>Delegated worker</dd>
          </div>
        ) : null}
        {invocation.updatedAt &&
        Number.isFinite(Date.parse(invocation.updatedAt)) ? (
          <div>
            <dt>Recorded</dt>
            <dd>
              <time dateTime={invocation.updatedAt}>
                {displayTimestamp(invocation.updatedAt)}
              </time>
            </dd>
          </div>
        ) : null}
        {invocation.durationMs !== undefined ? (
          <div>
            <dt>Duration</dt>
            <dd>{formatRunElapsed(invocation.durationMs)}</dd>
          </div>
        ) : null}
        {invocation.directory ? (
          <div className="chat-activity-directory">
            <dt>Working directory</dt>
            <dd>
              <code>{invocation.directory}</code>
            </dd>
          </div>
        ) : null}
      </dl>
      {invocation.summary || invocation.title ? (
        <p className="chat-activity-note chat-activity-tool-summary">
          {invocation.summary || invocation.title}
        </p>
      ) : null}
      {command ? (
        <ToolPayload
          copyLabel="Copy command"
          format="console"
          kind="command"
          label="Command"
          text={command}
        />
      ) : null}
      {paths.length ? (
        <ul aria-label="Paths" className="chat-activity-paths">
          {paths.map((path) => (
            <li className="chat-activity-path" key={path}>
              <UiIcon icon={FileText} size="xs" />
              <code>{path}</code>
            </li>
          ))}
        </ul>
      ) : null}
      <ToolOutputBlocks blocks={invocation.outputBlocks} sources={sources} />
      {invocation.truncated ? (
        <p className="chat-activity-note">This output was truncated.</p>
      ) : null}
      {output && !invocation.outputBlocks.length ? (
        <details className="chat-activity-more">
          <summary>Full result</summary>
          <ToolPayload copyLabel="Copy result" label="Result" text={output} />
        </details>
      ) : null}
      {input && input !== command ? (
        <details className="chat-activity-more">
          <summary>Input</summary>
          <ToolPayload copyLabel="Copy input" label="Input" text={input} />
        </details>
      ) : null}
      {!invocation.error &&
      !command &&
      !invocation.outputBlocks.length &&
      !output &&
      !input ? (
        <p className="chat-activity-note">No details recorded.</p>
      ) : null}
    </>
  );
}

/**
 * Progressive-disclosure shell for normalized invocation parts. Format-specific
 * payload rendering stays in the shared typed-block registry; this component
 * owns only ordering, status, and audit chrome.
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
          <UiIcon icon={statusIcons[status]} size="xs" />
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
              const expandable = hasDetails(invocation);
              const row = (
                <>
                  <span
                    aria-hidden="true"
                    className="chat-activity-mark"
                    data-status={invocation.status}
                  >
                    <UiIcon icon={statusIcons[invocation.status]} size="xs" />
                  </span>
                  <span className="chat-activity-title">
                    <strong>{invocation.label}</strong>
                    {invocation.target ? (
                      <small
                        id={`${detailId}-target`}
                        title={invocation.target}
                      >
                        {invocation.target}
                      </small>
                    ) : null}
                  </span>
                  <span
                    className="chat-activity-row-metadata"
                    data-status={invocation.status}
                    id={`${detailId}-state`}
                  >
                    {stateLabel(invocation)}
                    {invocation.durationMs === undefined ? null : (
                      <small>{formatRunElapsed(invocation.durationMs)}</small>
                    )}
                  </span>
                  {expandable ? (
                    <UiIcon
                      className="chat-activity-chevron"
                      icon={ChevronRight}
                      size="xs"
                    />
                  ) : null}
                </>
              );
              return (
                <li
                  data-step-status={invocation.status}
                  data-tool-origin={invocation.origin}
                  key={key}
                >
                  {expandable ? (
                    <>
                      <button
                        aria-controls={detailId}
                        aria-describedby={
                          invocation.target
                            ? `${detailId}-target ${detailId}-state`
                            : `${detailId}-state`
                        }
                        aria-expanded={selected}
                        aria-label={`${selected ? "Hide" : "Show"} ${invocation.label} details`}
                        className="chat-activity-row"
                        onClick={() =>
                          setSelectedKey(selected ? undefined : key)
                        }
                        type="button"
                      >
                        {row}
                      </button>
                      <div
                        className="chat-activity-details"
                        data-tool-detail="true"
                        hidden={!selected}
                        id={detailId}
                      >
                        {selected ? (
                          <InvocationDetail
                            invocation={invocation}
                            sources={sources}
                          />
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <div className="chat-activity-row">{row}</div>
                  )}
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>
    </div>
  );
}
