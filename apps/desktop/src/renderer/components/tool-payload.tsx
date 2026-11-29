import { Button } from "@doolittle/ui";
import { Copy } from "lucide-react";
import { copyContextText } from "../context-menu-clipboard";
import { MessageMarkdown } from "./message-markdown";
import { UiIcon } from "./UiIcon";
import "../chat/chat-activity.css";

export const MAX_PAYLOAD_DISPLAY_CHARACTERS = 40_000;

export type ToolPayloadFormat =
  | "auto"
  | "console"
  | "text"
  | "json"
  | "diff"
  | "markdown";

/**
 * JSON is a structural data format, never a prose guess. Only object/array
 * payloads are formatted; scalar-looking shell lines remain literal text.
 */
export function formatJsonPayload(text: string): string | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return undefined;
  }
}

function diffLineKind(
  line: string,
): "header" | "added" | "removed" | undefined {
  if (/^(?:\+\+\+|---|diff |index |@@)/u.test(line)) return "header";
  if (line.startsWith("+")) return "added";
  if (line.startsWith("-")) return "removed";
}

function DiffPayloadText({ text }: { text: string }) {
  const lines = text.split("\n");
  if (lines.length > 1_200) return <>{text}</>;
  return (
    <>
      {lines.map((line, index) => (
        <span
          data-diff-line={diffLineKind(line)}
          // biome-ignore lint/suspicious/noArrayIndexKey: These are positional lines in a read-only payload.
          key={index}
        >
          {line}
          {index < lines.length - 1 ? "\n" : ""}
        </span>
      ))}
    </>
  );
}

function JsonPayloadText({
  formatted,
  invalid,
  text,
}: {
  formatted?: string;
  invalid: boolean;
  text: string;
}) {
  if (invalid) {
    return (
      <>
        <p className="chat-activity-note">Invalid JSON payload.</p>
        <pre>
          <code>{text}</code>
        </pre>
      </>
    );
  }
  return (
    <details className="chat-activity-json" open>
      <summary>Formatted JSON</summary>
      <pre>
        <code>{formatted ?? text}</code>
      </pre>
    </details>
  );
}

export function ToolPayload({
  label,
  text,
  copyLabel,
  kind,
  markdown = false,
  format = "auto",
  truncated = false,
}: {
  label: string;
  text: string;
  copyLabel: string;
  kind?: "command" | "stderr" | "diff";
  /** Set only for action output verified as authored markdown prose. */
  markdown?: boolean;
  /**
   * Typed output blocks pass their proven format. `auto` retains the legacy
   * detail-surface behavior: command/error streams stay literal, while object
   * or array JSON receives structured JSON treatment.
   */
  format?: ToolPayloadFormat;
  /** The source evidence was already truncated before reaching this preview. */
  truncated?: boolean;
}) {
  const resolvedFormat = markdown
    ? "markdown"
    : format !== "auto"
      ? format
      : kind === "diff"
        ? "diff"
        : kind
          ? "console"
          : formatJsonPayload(text)
            ? "json"
            : "text";
  const formattedJson =
    resolvedFormat === "json" ? formatJsonPayload(text) : undefined;
  const displaySource = formattedJson ?? text;
  const clipped = displaySource.length > MAX_PAYLOAD_DISPLAY_CHARACTERS;
  const preview = clipped
    ? displaySource.slice(0, MAX_PAYLOAD_DISPLAY_CHARACTERS)
    : displaySource;
  const preformatted =
    resolvedFormat === "console" ||
    resolvedFormat === "text" ||
    resolvedFormat === "diff";

  return (
    <section
      className="chat-activity-payload"
      data-format={resolvedFormat}
      data-kind={kind}
    >
      <div className="chat-activity-payload-heading">
        <span className="chat-activity-payload-label">{label}</span>
        {truncated ? <small>Source truncated</small> : null}
        {clipped ? <small>Preview · 40,000 characters</small> : null}
        <Button
          className="chat-activity-copy"
          onClick={() => void copyContextText(text)}
          size="sm"
          type="button"
          variant="ghost"
        >
          <UiIcon icon={Copy} size="xs" />
          {copyLabel}
        </Button>
      </div>
      {resolvedFormat === "markdown" ? (
        <section
          aria-label={label}
          className="chat-activity-prose-output"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Output can exceed both axes and must be keyboard-scrollable.
          tabIndex={0}
        >
          <MessageMarkdown text={preview} />
        </section>
      ) : (
        <section
          aria-label={label}
          className="chat-activity-console"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Output can exceed both axes and must be keyboard-scrollable.
          tabIndex={0}
        >
          {resolvedFormat === "json" ? (
            <JsonPayloadText
              formatted={preview}
              invalid={formattedJson === undefined}
              text={preview}
            />
          ) : preformatted ? (
            <pre>
              <code>
                {resolvedFormat === "diff" ? (
                  <DiffPayloadText text={preview} />
                ) : (
                  preview
                )}
              </code>
            </pre>
          ) : null}
        </section>
      )}
    </section>
  );
}
