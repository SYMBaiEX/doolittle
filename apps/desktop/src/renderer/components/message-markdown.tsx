import { type ComponentProps, useState } from "react";
import {
  defaultComponents,
  defaultRehypePlugins,
  Streamdown,
  type StreamdownProps,
} from "streamdown";
import { MessageMarkdownCode } from "./MessageCodeBlock";
import { safeHttpMessageUrl } from "./message-output";
import { rehypeTaskCheckboxLabels } from "./rehype-task-checkbox-labels";
import "./message-content.css";

/**
 * One markdown pipeline for every user-facing prose surface: assistant
 * messages and prose tool results share the exact same component mapping,
 * control set, link safety and URL sanitization, so a surface can never drift
 * into a less-safe or less-capable rendering of the same authored markdown.
 */
export function safeMessageUrl(url: string, key: string): string | null {
  if (key === "src") return safeHttpMessageUrl(url);
  return /^(?:#|https?:|mailto:)/iu.test(url.trim()) ? url.trim() : null;
}

type MessageLinkProps = ComponentProps<typeof defaultComponents.a>;

function MessageLink({ href, node, ...props }: MessageLinkProps) {
  const fragment = typeof href === "string" ? href.trim() : "";
  // Footnotes and other same-document references must navigate locally rather
  // than opening the external-link safety modal in a new browsing context.
  if (fragment.startsWith("#") && safeMessageUrl(fragment, "href")) {
    const { rel: _rel, target: _target, ...anchorProps } = props;
    return <a {...anchorProps} data-streamdown="link" href={fragment} />;
  }
  return <defaultComponents.a {...props} href={href} node={node} />;
}

function MessageImage({
  alt,
  src,
  title,
  width,
  height,
}: ComponentProps<"img"> & { node?: unknown }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const safeSrc = typeof src === "string" ? safeHttpMessageUrl(src) : null;
  if (!safeSrc || failedSrc === safeSrc) {
    return (
      <span data-message-image-unavailable="true">
        {alt?.trim() || "Image unavailable"}
      </span>
    );
  }
  return (
    <img
      alt={alt ?? ""}
      height={height}
      loading="lazy"
      onError={() => setFailedSrc(safeSrc)}
      referrerPolicy="no-referrer"
      src={safeSrc}
      title={title}
      width={width}
    />
  );
}

const MARKDOWN_COMPONENTS: StreamdownProps["components"] = {
  a: MessageLink,
  code: MessageMarkdownCode,
  img: MessageImage,
};
const MARKDOWN_CONTROLS: StreamdownProps["controls"] = {
  code: false,
  table: { copy: true, download: false, fullscreen: false },
};
// Passing rehypePlugins replaces Streamdown's default list entirely, so the
// stock raw/sanitize/harden chain is re-spread verbatim (the exported record
// is keyed; Streamdown's own default prop is Object.values of it in the same
// insertion order) and the task-checkbox labeling runs after it: the added
// accessible name is plain extracted text and cannot reintroduce markup the
// sanitizer removed. Module-level constant because Streamdown memoizes blocks
// by plugin-list reference.
const MARKDOWN_REHYPE_PLUGINS: StreamdownProps["rehypePlugins"] = [
  ...Object.values(defaultRehypePlugins),
  rehypeTaskCheckboxLabels,
];
const MARKDOWN_LINK_SAFETY = { enabled: true };

export function MessageMarkdown({
  text,
  className = "chat-message-prose",
  pending = false,
}: {
  text: string;
  className?: string;
  pending?: boolean;
}) {
  return (
    <Streamdown
      animated={false}
      caret="circle"
      className={className}
      components={MARKDOWN_COMPONENTS}
      controls={MARKDOWN_CONTROLS}
      dir="auto"
      isAnimating={pending}
      linkSafety={MARKDOWN_LINK_SAFETY}
      mode={pending ? "streaming" : "static"}
      normalizeHtmlIndentation
      rehypePlugins={MARKDOWN_REHYPE_PLUGINS}
      urlTransform={safeMessageUrl}
    >
      {text}
    </Streamdown>
  );
}
