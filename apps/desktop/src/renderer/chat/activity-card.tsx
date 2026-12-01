import { ContextActionMenu, ContextActionOverflowTrigger } from "@doolittle/ui";
import {
  Bot,
  Check,
  ChevronRight,
  Clock3,
  FilePenLine,
  FileText,
  Globe,
  Image,
  LoaderCircle,
  Minus,
  Search,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { formatToolPayload } from "../components/message-output";
import { ToolOutputBlocks } from "../components/tool-output-blocks";
import { ToolPayload } from "../components/tool-payload";
import { UiIcon } from "../components/UiIcon";
import { copyContextText } from "../context-menu-clipboard";
import { displayTimestamp } from "../lib";
import type { ReceiptMutationEvidence } from "./invocation-projection";
import type {
  SourceReference,
  ToolInvocation,
  ToolInvocationStatus,
} from "./models";
import { formatCount, formatRunElapsed } from "./run-activity";
import "./chat-activity.css";

/**
 * The one honest activity card system. Normalized invocations, workspace
 * mutations, and approval entries all render through this row chrome and
 * detail pipeline, so live receipts and settled invocation evidence never
 * diverge into parallel projections of the same facts.
 */

export const activityCardStatusIcons: Record<
  ToolInvocationStatus,
  typeof Check
> = {
  queued: Clock3,
  running: LoaderCircle,
  completed: Check,
  failed: TriangleAlert,
  cancelled: Minus,
  waiting: Clock3,
  unreported: Minus,
};

export function ActivityStatusMark({
  status,
}: {
  status: ToolInvocationStatus;
}) {
  return (
    <span
      aria-hidden="true"
      className="chat-activity-mark"
      data-status={status}
    >
      <UiIcon icon={activityCardStatusIcons[status]} size="xs" />
    </span>
  );
}

const shellActions = new Set([
  "SHELL",
  "SHELL_COMMAND",
  "RUN_IN_TERMINAL",
  "TERMINAL_SHELL",
]);

function normalizedActionKey(action: string): string {
  return action.toUpperCase().replace(/[\s-]+/gu, "_");
}

/**
 * Quiet per-action iconography for rows, mapped only for action families the
 * evidence contract actually proves. Unknown actions render no kind icon
 * rather than a misleading generic one.
 */
export function invocationKindIcon(
  invocation: ToolInvocation,
): typeof Check | undefined {
  if (invocation.origin === "delegated") {
    switch (invocation.kind) {
      case "read":
        return FileText;
      case "search":
        return Search;
      case "edit":
      case "delete":
      case "move":
        return FilePenLine;
      case "execute":
        return SquareTerminal;
      case "fetch":
        return Globe;
      default:
        return Bot;
    }
  }
  const action = normalizedActionKey(invocation.action);
  if (shellActions.has(action)) return SquareTerminal;
  switch (action) {
    case "READ_FILE":
      return FileText;
    case "WRITE_FILE":
    case "PATCH_FILE":
    case "CREATE_DIRECTORY":
    case "EDIT_FILE":
      return FilePenLine;
    case "SEARCH_FILES":
    case "DOOLITTLE_SESSION_SEARCH":
      return Search;
    case "WEB_SEARCH":
    case "DOOLITTLE_RESEARCH":
      return Globe;
    case "DOOLITTLE_CONSULT_BOT":
    case "TASKS_SPAWN_AGENT":
      return Bot;
    case "GENERATE_MEDIA":
      return Image;
    default:
      return undefined;
  }
}

/**
 * Truthful settlement wording: a completed invocation whose evidence is only
 * the action return event is "Returned", not "Completed" — no tool result was
 * reported. Everything else follows the recorded status vocabulary.
 */
export function invocationStateLabel(invocation: ToolInvocation): string {
  if (typeof invocation.exitCode === "number") {
    return `${invocation.status === "failed" ? "Failed · " : ""}Exit ${invocation.exitCode}`;
  }
  switch (invocation.status) {
    case "completed":
      return invocation.completionEvidence === "action-returned"
        ? "Returned"
        : "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Stopped";
    case "unreported":
      return "Result unavailable";
    case "running":
      return "Running";
    case "waiting":
      return "Waiting";
    default:
      return "Queued";
  }
}

/** Expandable whenever any detail evidence exists beyond the row itself. */
export function invocationHasDetails(invocation: ToolInvocation): boolean {
  return Boolean(
    invocation.summary ||
      invocation.title ||
      invocation.error ||
      invocation.command ||
      invocation.commandDetail ||
      invocation.directory ||
      invocation.paths?.length ||
      invocation.outputBlocks.length ||
      invocation.input !== undefined ||
      invocation.output !== undefined ||
      invocation.durationMs !== undefined,
  );
}

/**
 * Shared row chrome for one activity entry: status mark, label, target,
 * truthful state text, duration, and progressive disclosure. Detail content
 * renders lazily so expensive payload surfaces only exist while inspected.
 */
export function ActivityCardRow({
  detailId,
  status,
  label,
  target,
  stateText,
  durationMs,
  origin,
  kindIcon,
  copyOutput,
  expandable,
  selected,
  onToggle,
  renderDetail,
}: {
  detailId: string;
  status: ToolInvocationStatus;
  label: string;
  target?: string;
  stateText: string;
  durationMs?: number;
  origin?: "delegated";
  /** Quiet per-action family icon; absent when evidence proves no known family. */
  kindIcon?: typeof Check;
  /**
   * Row-level audit copy action for raw output. Presence of this object keeps
   * the context-menu wrapper mounted across live updates (preserving row
   * identity and focus); the item is disabled while no output is recorded.
   */
  copyOutput?: { text?: string };
  expandable: boolean;
  selected: boolean;
  onToggle?: () => void;
  renderDetail?: () => ReactNode;
}) {
  const row = (
    <>
      <ActivityStatusMark status={status} />
      <span className="chat-activity-title">
        {kindIcon ? (
          <span aria-hidden="true" className="chat-activity-kind">
            <UiIcon icon={kindIcon} size="xs" />
          </span>
        ) : null}
        <strong>{label}</strong>
        {target ? (
          <small id={`${detailId}-target`} title={target}>
            {target}
          </small>
        ) : null}
      </span>
      <span
        className="chat-activity-row-metadata"
        data-status={status}
        id={`${detailId}-state`}
      >
        {stateText}
        {durationMs === undefined ? null : (
          <small>{formatRunElapsed(durationMs)}</small>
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
  const rowButton =
    expandable && onToggle ? (
      <button
        aria-controls={detailId}
        aria-describedby={
          target ? `${detailId}-target ${detailId}-state` : `${detailId}-state`
        }
        aria-expanded={selected}
        aria-label={`${selected ? "Hide" : "Show"} ${label} details`}
        className="chat-activity-row"
        onClick={onToggle}
        type="button"
      >
        {row}
      </button>
    ) : (
      <div className="chat-activity-row">{row}</div>
    );
  return (
    <li data-step-status={status} data-tool-origin={origin}>
      {copyOutput ? (
        <ContextActionMenu
          items={[
            {
              id: "copy-output",
              label: "Copy tool output",
              disabled: copyOutput.text === undefined,
              onSelect: () => void copyContextText(copyOutput.text ?? ""),
            },
          ]}
          label={`Tool actions for ${label}`}
          scopeKey={detailId}
          trigger={
            <ContextActionOverflowTrigger
              density="compact"
              title={`Tool actions for ${label}`}
            />
          }
          className="dl-context-action-menu-row"
        >
          {rowButton}
        </ContextActionMenu>
      ) : (
        rowButton
      )}
      {expandable && onToggle ? (
        <div
          className="chat-activity-details"
          data-tool-detail="true"
          hidden={!selected}
          id={detailId}
        >
          {selected && renderDetail ? renderDetail() : null}
        </div>
      ) : null}
    </li>
  );
}

/** Normalized invocation detail: facts, command, paths, typed output blocks, audit disclosures. */
export function InvocationDetail({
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
      !invocation.summary &&
      !invocation.title &&
      !invocation.outputBlocks.length &&
      !invocation.directory &&
      !paths.length &&
      invocation.durationMs === undefined &&
      !output &&
      !input ? (
        <p className="chat-activity-note">No details recorded.</p>
      ) : null}
    </>
  );
}

/**
 * Workspace-mutation detail: verified local-change facts exactly as recorded.
 * Mutation evidence is not a tool invocation, so it never fabricates command
 * or output sections.
 */
export function MutationDetail({
  mutation,
  updatedAt,
}: {
  mutation: ReceiptMutationEvidence;
  updatedAt?: string;
}) {
  return (
    <>
      <dl className="chat-activity-facts">
        {updatedAt && Number.isFinite(Date.parse(updatedAt)) ? (
          <div>
            <dt>Recorded</dt>
            <dd>
              <time dateTime={updatedAt}>{displayTimestamp(updatedAt)}</time>
            </dd>
          </div>
        ) : null}
        {mutation.bytes !== undefined ? (
          <div>
            <dt>Size</dt>
            <dd>{formatCount(mutation.bytes, "byte")}</dd>
          </div>
        ) : null}
        {mutation.replacements !== undefined ? (
          <div>
            <dt>Replacements</dt>
            <dd>{mutation.replacements}</dd>
          </div>
        ) : null}
      </dl>
      {mutation.message ? (
        <p className="chat-activity-note chat-activity-tool-summary">
          {mutation.message}
        </p>
      ) : null}
      {mutation.path ? (
        <ul aria-label="Paths" className="chat-activity-paths">
          <li className="chat-activity-path">
            <UiIcon icon={FilePenLine} size="xs" />
            <code>{mutation.path}</code>
          </li>
        </ul>
      ) : null}
    </>
  );
}
