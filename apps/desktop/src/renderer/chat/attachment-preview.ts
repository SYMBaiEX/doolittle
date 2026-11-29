import { useEffect, useRef, useState } from "react";
import type { ManagedAttachmentDescriptor } from "../../shared/contracts";

/**
 * Attachment preview projection. Bytes are read through the privileged desktop
 * bridge, which re-verifies the managed store's sidecar, containment, size,
 * and SHA-256 integrity before anything reaches the renderer. Object URLs are
 * revoked on cleanup so long transcripts do not pin attachment memory.
 */
export type AttachmentContentState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; objectUrl: string; bytes: Uint8Array }
  | { status: "error"; error: string };

/**
 * Whether an element has entered the viewport. When IntersectionObserver is
 * unavailable (tests, very old shells) the content is treated as visible so
 * previews degrade to eager loading rather than never appearing.
 */
export function useInViewport<T extends Element>(enabled = true) {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (!enabled || inView) return;
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "128px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, inView]);
  return { ref, inView };
}

export function useAttachmentContent(
  attachment: ManagedAttachmentDescriptor,
  botId: string | undefined,
  enabled: boolean,
): AttachmentContentState {
  const [state, setState] = useState<AttachmentContentState>({
    status: "idle",
  });
  useEffect(() => {
    if (!enabled) {
      setState({ status: "idle" });
      return;
    }
    const bridge = window.doolittle?.readChatAttachment;
    if (!bridge) {
      setState({ status: "error", error: "Preview is unavailable." });
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    setState({ status: "loading" });
    bridge({ attachmentId: attachment.id, ...(botId ? { botId } : {}) })
      .then((content) => {
        if (cancelled) return;
        if (
          content.descriptor.id !== attachment.id ||
          content.descriptor.sha256 !== attachment.sha256 ||
          content.bytes.byteLength !== attachment.sizeBytes
        ) {
          setState({
            status: "error",
            error: "Preview is unavailable for this attachment.",
          });
          return;
        }
        // Copy once into a fresh ArrayBuffer-backed view so the blob never
        // references shared or detached IPC memory.
        const bytes = new Uint8Array(content.bytes);
        objectUrl = URL.createObjectURL(
          new Blob([bytes], { type: attachment.mimeType }),
        );
        setState({ status: "ready", objectUrl, bytes });
      })
      .catch(() => {
        if (!cancelled) {
          setState({
            status: "error",
            error: "Preview is unavailable for this attachment.",
          });
        }
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [
    attachment.id,
    attachment.sha256,
    attachment.sizeBytes,
    attachment.mimeType,
    botId,
    enabled,
  ]);
  return state;
}

const TEXT_PREVIEWABLE_MIME = /^text\//u;
const TEXT_PREVIEWABLE_APPLICATION = new Set([
  "application/json",
  "application/xml",
  "application/yaml",
  "application/x-yaml",
  "application/toml",
  "application/javascript",
  "application/typescript",
]);

/** Documents can honestly preview only when their bytes are readable text. */
export function isTextPreviewable(mimeType: string): boolean {
  return (
    TEXT_PREVIEWABLE_MIME.test(mimeType) ||
    TEXT_PREVIEWABLE_APPLICATION.has(mimeType)
  );
}

export const ATTACHMENT_TEXT_PREVIEW_BYTES = 32 * 1024;

export interface AttachmentTextPreview {
  text: string;
  truncated: boolean;
}

export function attachmentTextPreview(
  bytes: Uint8Array,
): AttachmentTextPreview {
  const truncated = bytes.byteLength > ATTACHMENT_TEXT_PREVIEW_BYTES;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(
    bytes.subarray(0, ATTACHMENT_TEXT_PREVIEW_BYTES),
  );
  return { text, truncated };
}
