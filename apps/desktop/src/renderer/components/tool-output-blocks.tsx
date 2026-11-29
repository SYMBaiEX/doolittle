import {
  attachmentSize,
  type SourceReference,
  type ToolInvocationOutputBlock,
} from "../chat/models";
import { MessageCodeBlock, messageCodeLanguage } from "./MessageCodeBlock";
import { safeHttpMessageUrl } from "./message-output";
import { ToolPayload, type ToolPayloadFormat } from "./tool-payload";
import "../chat/chat-activity.css";

function blockLabel(block: ToolInvocationOutputBlock): string {
  switch (block.type) {
    case "console":
      return block.stream === "stderr"
        ? "Standard error"
        : block.stream === "stdout"
          ? "Standard output"
          : "Output";
    case "diff":
      return "Diff";
    case "json":
      return "JSON";
    case "markdown":
      return "Result";
    case "code":
      return "Code";
    case "text":
      return "Output";
    case "sources":
      return "Sources";
    case "artifact-ref":
      return "Artifact reference";
  }
}

function copyLabel(block: ToolInvocationOutputBlock): string {
  switch (block.type) {
    case "console":
      return block.stream === "stderr" ? "Copy error output" : "Copy output";
    case "diff":
      return "Copy diff";
    case "json":
      return "Copy JSON";
    case "markdown":
      return "Copy result";
    case "code":
      return "Copy code";
    case "text":
      return "Copy output";
    case "sources":
    case "artifact-ref":
      return "Copy";
  }
}

function payloadFormat(
  block: Extract<
    ToolInvocationOutputBlock,
    { type: "console" | "diff" | "json" | "markdown" | "text" }
  >,
): ToolPayloadFormat {
  switch (block.type) {
    case "console":
      return "console";
    case "diff":
      return "diff";
    case "json":
      return "json";
    case "markdown":
      return "markdown";
    case "text":
      return "text";
  }
}

function payloadText(
  block: Extract<
    ToolInvocationOutputBlock,
    { type: "console" | "diff" | "json" | "markdown" | "text" }
  >,
): string {
  switch (block.type) {
    case "console":
    case "text":
      return block.text;
    case "diff":
      return block.diff;
    case "json":
      return block.json;
    case "markdown":
      return block.markdown;
  }
}

function SourcesOutput({
  block,
  sourcesById,
}: {
  block: Extract<ToolInvocationOutputBlock, { type: "sources" }>;
  sourcesById: ReadonlyMap<string, SourceReference>;
}) {
  const references = block.sourceIds
    .map((id) => sourcesById.get(id))
    .filter((source): source is SourceReference => Boolean(source))
    .slice(0, 10);
  return (
    <section
      aria-label="Sources"
      className="chat-activity-sources"
      data-output-block="sources"
    >
      <div className="chat-activity-source-heading">Sources</div>
      {references.length ? (
        <ol>
          {references.flatMap((source) => {
            const url = safeHttpMessageUrl(source.url);
            if (!url) return [];
            return [
              <li key={source.id}>
                <a href={url} rel="noreferrer" target="_blank">
                  {source.title}
                  <small>{new URL(url).hostname}</small>
                </a>
                {source.excerpt ? <p>{source.excerpt.slice(0, 360)}</p> : null}
              </li>,
            ];
          })}
        </ol>
      ) : (
        <p className="chat-activity-note">
          Source details are unavailable for this evidence.
        </p>
      )}
    </section>
  );
}

function ArtifactOutput({
  block,
}: {
  block: Extract<ToolInvocationOutputBlock, { type: "artifact-ref" }>;
}) {
  const { artifact } = block;
  const metadata = [
    artifact.kind,
    artifact.mimeType,
    artifact.sizeBytes !== undefined
      ? attachmentSize(artifact.sizeBytes)
      : undefined,
  ].filter(Boolean);
  return (
    <section
      aria-label={`Artifact reference ${artifact.name}`}
      className="chat-output-artifact"
      data-output-block="artifact-ref"
    >
      <span className="chat-activity-payload-label">Artifact reference</span>
      <span className="chat-output-artifact-name">{artifact.name}</span>
      {metadata.length ? (
        <span className="chat-output-artifact-metadata">
          {metadata.join(" · ")}
        </span>
      ) : null}
    </section>
  );
}

export function ToolOutputBlock({
  block,
  sourcesById,
}: {
  block: ToolInvocationOutputBlock;
  sourcesById: ReadonlyMap<string, SourceReference>;
}) {
  if (block.type === "sources") {
    return <SourcesOutput block={block} sourcesById={sourcesById} />;
  }
  if (block.type === "artifact-ref") return <ArtifactOutput block={block} />;
  if (block.type === "code") {
    const { label, language } = messageCodeLanguage(block.language ?? "text");
    return (
      <div className="chat-output-code" data-output-block="code">
        {block.truncated ? (
          <p className="chat-activity-note">Source truncated</p>
        ) : null}
        <MessageCodeBlock
          code={block.code}
          filename=""
          label={label}
          language={language}
          lineNumbers={
            label !== "Text" && language !== "bash" && language !== "diff"
          }
          startLine={1}
        />
      </div>
    );
  }

  return (
    <div data-output-block={block.type}>
      <ToolPayload
        copyLabel={copyLabel(block)}
        format={payloadFormat(block)}
        kind={
          block.type === "diff"
            ? "diff"
            : block.type === "console" && block.stream === "stderr"
              ? "stderr"
              : undefined
        }
        label={blockLabel(block)}
        markdown={block.type === "markdown"}
        text={payloadText(block)}
        truncated={block.truncated}
      />
    </div>
  );
}

/**
 * Renderer registry for the conservative typed output blocks produced by the
 * round-34 presentation adapter. Unknown evidence never reaches this component
 * as markdown; the adapter must prove the block type first.
 */
export function ToolOutputBlocks({
  blocks,
  sources = [],
}: {
  blocks: readonly ToolInvocationOutputBlock[];
  sources?: readonly SourceReference[];
}) {
  if (!blocks.length) return null;
  const sourcesById = new Map(sources.map((source) => [source.id, source]));
  return (
    <div className="chat-output-blocks">
      {blocks.map((block) => (
        <ToolOutputBlock
          block={block}
          key={block.id}
          sourcesById={sourcesById}
        />
      ))}
    </div>
  );
}
