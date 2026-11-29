import { parseWalletActivityReceipt } from "@doolittle/contracts/wallet-activity";
import { AlertCircle, Bot, LoaderCircle } from "lucide-react";
import { Fragment, type ReactNode, useId, useMemo } from "react";
import { MessageMarkdown } from "../components/message-markdown";
import { UiIcon } from "../components/UiIcon";
import { WalletActivityCard } from "../components/WalletActivityCard";
import { displayTimestamp } from "../lib";
import { ToolInvocationEvidence } from "./ChatToolInvocationEvidence";
import { ContextCapsuleIcon, contextCapsuleLabel } from "./ContextCapsuleIcon";
import { MessageAttachmentList } from "./MessageAttachmentList";
import type {
  ChatPresentationMessage,
  ChatPresentationPart,
  RunReceipt,
} from "./models";
import { RunReceiptView } from "./RunReceiptView";
import { SourceTray } from "./SourceTray";
import {
  deriveTurnActivitySummary,
  formatTurnActivitySummary,
} from "./turn-activity-summary";
import "./turn-activity-summary.css";

export function ChatMessage({
  message,
  botId,
  botName = "Doolittle",
  progress,
  receipt,
  actions,
  retryDisabled,
  onRetry,
  onViewChanges,
}: {
  message: ChatPresentationMessage;
  botId?: string;
  botName?: string;
  progress?: string;
  receipt?: RunReceipt;
  actions: ReactNode;
  retryDisabled?: boolean;
  onRetry?: () => void;
  onViewChanges?: () => void;
}) {
  const authorId = useId();
  const timestampId = useId();
  const assistant = message.role === "assistant";
  const author = assistant ? botName : "You";
  const active = message.status === "streaming" || message.status === "waiting";
  const textParts = message.parts.filter(
    (part): part is Extract<ChatPresentationPart, { type: "text" }> =>
      part.type === "text",
  );
  const toolParts = message.parts.filter(
    (
      part,
    ): part is Extract<ChatPresentationPart, { type: "tool-invocation" }> =>
      part.type === "tool-invocation",
  );
  const attachmentParts = message.parts.filter(
    (part): part is Extract<ChatPresentationPart, { type: "attachment" }> =>
      part.type === "attachment",
  );
  const hasText = textParts.some((part) => part.markdown.length > 0);
  const invocations = toolParts.map((part) => part.invocation);
  const hasRuntimeInvocations = invocations.some(
    (invocation) => invocation.evidence === "runtime",
  );
  const hasRecordedActivity = Boolean(
    receipt?.events.some((event) => event.activity),
  );
  const receiptNeedsAttention = Boolean(
    receipt &&
      (receipt.latest.run.pendingApprovals > 0 ||
        receipt.latest.run.errorMessage ||
        receipt.latest.run.status === "error" ||
        receipt.latest.run.status === "cancelled"),
  );
  const hasLocalMutations = Boolean(receipt?.latest.run.localMutations.length);
  // Active/error/mutation runs still need receipt chrome. Settled tool-only
  // evidence is rendered once from the normalized invocation projection rather
  // than drawing a second receipt timeline for the same facts.
  const showRunReceipt = Boolean(
    assistant &&
      receipt &&
      (receiptNeedsAttention ||
        active ||
        hasLocalMutations ||
        (!hasRuntimeInvocations && hasRecordedActivity)),
  );
  const visibleInvocations = showRunReceipt
    ? invocations.filter((invocation) => invocation.evidence !== "runtime")
    : invocations;
  const walletReceipts = useMemo(
    () =>
      assistant
        ? (receipt?.latest.run.walletActivities ?? []).flatMap((value) => {
            const wallet = parseWalletActivityReceipt(value);
            return wallet
              ? [{ key: wallet.id ?? JSON.stringify(wallet), wallet }]
              : [];
          })
        : [],
    [assistant, receipt],
  );
  const sourceReferences = assistant ? (message.sources ?? []) : [];
  const hasEvidence = Boolean(
    sourceReferences.length ||
      showRunReceipt ||
      visibleInvocations.length ||
      walletReceipts.length,
  );
  const turnActivityLabel = useMemo(() => {
    const summary = deriveTurnActivitySummary(receipt);
    return summary ? formatTurnActivitySummary(summary) : "";
  }, [receipt]);

  const renderedParts: ReactNode[] = [];
  let evidenceRendered = false;
  const pushEvidence = () => {
    evidenceRendered = true;
    if (!hasEvidence) return;
    renderedParts.push(
      // Run chrome, normalized invocation evidence, and domain cards all belong
      // after answer text and before diagnostics in the round-34 shell order.
      <Fragment key="evidence">
        {sourceReferences.length ? (
          <SourceTray sources={sourceReferences} />
        ) : null}
        {receipt && showRunReceipt ? (
          <RunReceiptView
            botName={botName}
            onRetry={onRetry}
            onViewChanges={onViewChanges}
            pending={active}
            progress={progress}
            receipt={receipt}
            retryDisabled={retryDisabled}
          />
        ) : null}
        {visibleInvocations.length ? (
          <ToolInvocationEvidence
            invocations={visibleInvocations}
            pending={active}
            sources={message.sources}
          />
        ) : null}
        {walletReceipts.map(({ key, wallet }) => (
          <WalletActivityCard key={key} receipt={wallet} />
        ))}
      </Fragment>,
    );
  };
  const beginsPostTextSection = (part: ChatPresentationPart) =>
    part.type === "tool-invocation" ||
    part.type === "citation" ||
    part.type === "artifact" ||
    part.type === "attachment" ||
    (part.type === "notice" && part.id !== "notice:replay-gap");
  const firstAttachmentPartId = attachmentParts[0]?.id;

  for (const part of message.parts) {
    if (!evidenceRendered && beginsPostTextSection(part)) pushEvidence();
    switch (part.type) {
      case "text":
        if (part.markdown) {
          renderedParts.push(
            <div
              className="chat-message-text-part"
              data-part-id={part.id}
              data-part-type="text"
              key={part.id}
            >
              <MessageMarkdown
                pending={Boolean(part.streaming)}
                text={part.markdown}
              />
            </div>,
          );
        }
        break;
      case "notice":
        renderedParts.push(
          <div
            className={`chat-transcript-notice${
              part.tone === "error" ? " chat-transcript-notice--error" : ""
            }`}
            data-part-id={part.id}
            data-part-type="notice"
            key={part.id}
            role={part.tone === "error" ? "alert" : "status"}
          >
            <UiIcon icon={AlertCircle} size="sm" />
            <span>{part.text}</span>
            {part.id === "notice:message-error" &&
            !showRunReceipt &&
            onRetry ? (
              <button
                aria-label="Retry failed response in a new branch"
                className="chat-transcript-command"
                disabled={retryDisabled}
                onClick={onRetry}
                type="button"
              >
                Retry
              </button>
            ) : null}
          </div>,
        );
        break;
      case "tool-invocation":
        // Contiguous invocation parts are one progressive-disclosure evidence
        // group. Runtime rows represented by active or mutation receipts are not repeated.
        break;
      case "attachment":
        if (part.id === firstAttachmentPartId) {
          renderedParts.push(
            <MessageAttachmentList
              attachments={attachmentParts.map((value) => value.attachment)}
              botId={botId}
              key="attachments"
            />,
          );
        }
        break;
      case "citation":
      case "artifact":
      case "reasoning":
        // The round-34 adapter never emits these richer parts. Their renderers
        // belong with the future evidence contracts that actually produce them.
        break;
    }
  }
  if (!evidenceRendered) pushEvidence();

  return (
    <article
      aria-labelledby={`${authorId} ${timestampId}`}
      className={`chat-message ${message.role}`}
      data-message-role={message.role}
      data-message-state={message.status}
    >
      <header className="chat-turn-header">
        {assistant ? (
          <span aria-hidden="true" className="chat-turn-mark">
            <UiIcon icon={Bot} size="sm" />
          </span>
        ) : null}
        <span className="chat-turn-author" id={authorId}>
          {author}
        </span>
        <time dateTime={message.createdAt} id={timestampId}>
          {displayTimestamp(message.createdAt)}
        </time>
        {assistant && !active && turnActivityLabel ? (
          <span
            className="chat-turn-activity-summary"
            title={turnActivityLabel}
          >
            {turnActivityLabel}
          </span>
        ) : null}
        {assistant &&
        hasText &&
        message.status === "streaming" &&
        !showRunReceipt &&
        !toolParts.length ? (
          <span className="chat-turn-streaming">
            <UiIcon icon={LoaderCircle} size="xs" />
            Responding
          </span>
        ) : null}
      </header>
      <div className="chat-turn-content">
        {renderedParts}
        {!attachmentParts.length && message.attachments.length ? (
          // Compatibility fallback only. Adapter-produced rows expose
          // attachment parts, and those parts are the single rendered source.
          <MessageAttachmentList
            attachments={message.attachments}
            botId={botId}
          />
        ) : null}
        {!hasText && active && !receipt ? (
          <span className="chat-turn-working" role="status">
            <UiIcon icon={LoaderCircle} size="sm" />
            <span>{botName} is working</span>
          </span>
        ) : null}
        {!hasText &&
        !active &&
        !showRunReceipt &&
        assistant &&
        !toolParts.length ? (
          <p className="chat-turn-empty">No response text was returned.</p>
        ) : null}
        {message.role === "user" && message.contextCapsule ? (
          <div
            aria-label={
              "Attached " +
              message.contextCapsule.kind +
              " context for " +
              message.contextCapsule.path
            }
            className="chat-message-context-capsule"
            role="note"
          >
            <span aria-hidden="true">
              <ContextCapsuleIcon kind={message.contextCapsule.kind} />
            </span>
            <span title={message.contextCapsule.path}>
              {contextCapsuleLabel(message.contextCapsule.kind)} ·{" "}
              {message.contextCapsule.path}
            </span>
            {message.contextCapsule.source ? (
              <small>{message.contextCapsule.source}</small>
            ) : null}
          </div>
        ) : null}
        {message.role === "user" &&
        message.memoryMatch &&
        message.memoryMatch.count > 0 ? (
          <p className="chat-message-memory-source">
            {`${message.memoryMatch.count} saved profile ${
              message.memoryMatch.count === 1 ? "match" : "matches"
            } available to this turn`}
          </p>
        ) : null}
      </div>
      {actions ? <footer className="chat-turn-footer">{actions}</footer> : null}
    </article>
  );
}
