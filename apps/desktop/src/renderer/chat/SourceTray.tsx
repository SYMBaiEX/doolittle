import { ChevronRight, Globe } from "lucide-react";
import { useId, useState } from "react";
import { safeHttpMessageUrl } from "../components/message-output";
import { UiIcon } from "../components/UiIcon";
import type { SourceReference } from "./models";
import "./chat-sources.css";

const MAX_TRAY_SOURCES = 10;
const MAX_EXCERPT = 420;

interface TrayReference {
  source: SourceReference;
  url: string;
  host: string;
}

function trayReferences(sources: readonly SourceReference[]): TrayReference[] {
  return sources.flatMap((source) => {
    const url = safeHttpMessageUrl(source.url);
    if (!url) return [];
    try {
      return [{ source, url, host: new URL(url).hostname }];
    } catch {
      return [];
    }
  });
}

function cleanText(value: string | undefined, limit: number): string {
  if (!value) return "";
  const cleaned = value.replace(/\s+/gu, " ").trim();
  return cleaned.length <= limit
    ? cleaned
    : `${cleaned.slice(0, limit - 1).trimEnd()}…`;
}

/**
 * Message-level source evidence. The current contract proves that these sources
 * were retrieved during the assistant turn; it does not prove which claims they
 * support, so this tray intentionally exposes no claim-level citation affordance.
 */
export function SourceTray({
  sources,
}: {
  sources: readonly SourceReference[];
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const allReferences = trayReferences(sources);
  const references = allReferences.slice(0, MAX_TRAY_SOURCES);
  if (!allReferences.length) return null;

  const countLabel = `${allReferences.length} source${allReferences.length === 1 ? "" : "s"}`;
  const hosts = [...new Set(allReferences.map(({ host }) => host))];
  const visibleHosts = hosts.slice(0, 2).join(", ");
  const hostSummary =
    hosts.length > 2 ? `${visibleHosts} +${hosts.length - 2}` : visibleHosts;

  return (
    <section
      aria-label="Web search sources retrieved during this response"
      className="chat-source-tray"
    >
      <button
        aria-controls={`${id}-sources`}
        aria-expanded={expanded}
        aria-label={`${expanded ? "Hide" : "Show"} ${countLabel} from web search evidence`}
        className="chat-source-tray-trigger"
        onClick={() => setExpanded((current) => !current)}
        type="button"
      >
        <span aria-hidden="true" className="chat-source-tray-mark">
          <UiIcon icon={Globe} size="xs" />
        </span>
        <span className="chat-source-tray-heading">
          <strong>Sources</strong>
          <small>
            {countLabel} · web search evidence
            {hostSummary ? ` · ${hostSummary}` : ""}
          </small>
        </span>
        <UiIcon
          className="chat-source-tray-chevron"
          icon={ChevronRight}
          size="xs"
        />
      </button>
      <div
        className="chat-source-tray-panel"
        hidden={!expanded}
        id={`${id}-sources`}
      >
        {expanded ? (
          <>
            <ol>
              {references.map(({ source, url, host }, index) => {
                const excerpt = cleanText(source.excerpt, MAX_EXCERPT);
                const publishDate = cleanText(source.publishDate, 80);
                const metadata = [host, publishDate]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li key={source.id}>
                    <span aria-hidden="true" className="chat-source-index">
                      {index + 1}
                    </span>
                    <div className="chat-source-copy">
                      <a href={url} rel="noreferrer" target="_blank">
                        <span>{cleanText(source.title, 180) || host}</span>
                        <small>{metadata}</small>
                      </a>
                      {excerpt ? <p>{excerpt}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
            {allReferences.length > references.length ? (
              <p className="chat-source-tray-note">
                Showing the first {references.length} of {allReferences.length}{" "}
                sources.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
