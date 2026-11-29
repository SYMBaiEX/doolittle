import { Button, ContextActionMenu } from "@doolittle/ui";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Film,
  Image,
  LoaderCircle,
  MoreHorizontal,
  Music2,
} from "lucide-react";
import { useState } from "react";
import type {
  ManagedAttachmentDescriptor,
  ManagedAttachmentKind,
} from "../../shared/contracts";
import { UiIcon } from "../components/UiIcon";
import { copyContextText } from "../context-menu-clipboard";
import {
  attachmentTextPreview,
  isTextPreviewable,
  useAttachmentContent,
  useInViewport,
} from "./attachment-preview";
import { attachmentSize } from "./models";

const attachmentIcons = {
  audio: Music2,
  document: FileText,
  image: Image,
  video: Film,
} satisfies Record<ManagedAttachmentKind, typeof FileText>;

function AttachmentMediaBody({
  attachment,
  state,
}: {
  attachment: ManagedAttachmentDescriptor;
  state: ReturnType<typeof useAttachmentContent>;
}) {
  if (state.status === "ready") {
    if (attachment.kind === "image") {
      return (
        <img
          alt={attachment.name}
          className="chat-attachment-image"
          src={state.objectUrl}
        />
      );
    }
    if (attachment.kind === "audio") {
      return (
        // Attached audio has no truthful caption track in the descriptor contract.
        // biome-ignore lint/a11y/useMediaCaption: no caption payload exists
        <audio
          aria-label={`Attached audio ${attachment.name}`}
          className="chat-attachment-audio"
          controls
          src={state.objectUrl}
        />
      );
    }
    return (
      // Attached video has no truthful caption track in the descriptor contract.
      // biome-ignore lint/a11y/useMediaCaption: no caption payload exists
      <video
        aria-label={`Attached video ${attachment.name}`}
        className="chat-attachment-video"
        controls
        src={state.objectUrl}
      />
    );
  }
  if (state.status === "loading") {
    return (
      <span className="chat-attachment-preview-state" role="status">
        <UiIcon icon={LoaderCircle} size="xs" />
        Loading {attachment.kind}…
      </span>
    );
  }
  if (state.status === "error") {
    return (
      <span className="chat-attachment-preview-state" data-tone="error">
        {state.error}
      </span>
    );
  }
  return null;
}

function AttachmentCard({
  attachment,
  botId,
}: {
  attachment: ManagedAttachmentDescriptor;
  botId?: string;
}) {
  const isMedia =
    attachment.kind === "image" ||
    attachment.kind === "audio" ||
    attachment.kind === "video";
  const textPreviewable =
    attachment.kind === "document" && isTextPreviewable(attachment.mimeType);
  const [textExpanded, setTextExpanded] = useState(false);
  // Media previews load once the card nears the viewport; document text waits
  // for an explicit disclosure so long transcripts stay cheap.
  const { ref, inView } = useInViewport<HTMLSpanElement>(isMedia);
  const state = useAttachmentContent(
    attachment,
    botId,
    isMedia ? inView : textExpanded,
  );
  const textPreview =
    textPreviewable && state.status === "ready"
      ? attachmentTextPreview(state.bytes)
      : null;
  const showMediaBody = isMedia && state.status !== "idle";

  return (
    <>
      {showMediaBody ? (
        <div className="chat-attachment-preview" data-kind={attachment.kind}>
          <AttachmentMediaBody attachment={attachment} state={state} />
        </div>
      ) : null}
      {textPreviewable ? (
        <div className="chat-attachment-preview" data-kind="document">
          <Button
            aria-expanded={textExpanded}
            className="chat-attachment-text-toggle"
            onClick={() => setTextExpanded((value) => !value)}
            type="button"
            variant="ghost"
          >
            <UiIcon
              icon={textExpanded ? ChevronDown : ChevronRight}
              size="xs"
            />
            {textExpanded ? "Hide text preview" : "Preview text"}
          </Button>
          {textExpanded ? (
            textPreview ? (
              <>
                <pre className="chat-attachment-text">
                  <code>{textPreview.text}</code>
                </pre>
                {textPreview.truncated ? (
                  <span className="chat-attachment-preview-state">
                    Preview truncated; the attachment continues beyond this
                    point.
                  </span>
                ) : null}
              </>
            ) : state.status === "loading" ? (
              <span className="chat-attachment-preview-state" role="status">
                <UiIcon icon={LoaderCircle} size="xs" />
                Loading text…
              </span>
            ) : state.status === "error" ? (
              <span className="chat-attachment-preview-state" data-tone="error">
                {state.error}
              </span>
            ) : null
          ) : null}
        </div>
      ) : null}
      <span className="chat-message-attachment-row" ref={ref}>
        <span aria-hidden="true" className="chat-message-attachment-icon">
          <UiIcon icon={attachmentIcons[attachment.kind]} size="sm" />
        </span>
        <span className="chat-message-attachment-copy">
          <strong title={attachment.name}>{attachment.name}</strong>
          <small>
            {attachment.kind} · {attachmentSize(attachment.sizeBytes)}
          </small>
        </span>
      </span>
    </>
  );
}

export function MessageAttachmentList({
  attachments,
  botId,
}: {
  attachments?: ManagedAttachmentDescriptor[];
  botId?: string;
}) {
  if (!attachments?.length) return null;
  return (
    <ul aria-label="Message attachments" className="chat-message-attachments">
      {attachments.map((attachment) => (
        <li data-kind={attachment.kind} key={attachment.id}>
          <ContextActionMenu
            label="Attachment actions"
            scopeKey={attachment.id}
            items={[
              {
                id: "copy-name",
                label: "Copy attachment name",
                onSelect: () => void copyContextText(attachment.name),
              },
              {
                id: "copy-details",
                label: "Copy attachment details",
                onSelect: () =>
                  void copyContextText(
                    `${attachment.name}\n${attachment.kind}\n${attachmentSize(attachment.sizeBytes)}`,
                  ),
              },
            ]}
            trigger={
              <Button
                aria-label={`Actions for attachment ${attachment.name}`}
                className="chat-turn-action"
                size="sm"
                title="Attachment actions"
                type="button"
                variant="ghost"
              >
                <UiIcon icon={MoreHorizontal} size="sm" />
              </Button>
            }
          >
            <AttachmentCard attachment={attachment} botId={botId} />
          </ContextActionMenu>
        </li>
      ))}
    </ul>
  );
}
