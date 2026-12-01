import {
  Button,
  ContextActionMenu,
  ContextActionOverflowTrigger,
  ContextActionTriggerSlot,
  StateSurface,
} from "@doolittle/ui";
import { ArrowLeft } from "lucide-react";
import { useRef, useState } from "react";
import type { SessionSummary } from "../../shared/contracts";
import { OfflineRouteState } from "../components/OfflineRouteState";
import { UiIcon } from "../components/UiIcon";
import { EmptyBlock, PageHeader } from "../lib";
import { SessionDetail } from "./SessionDetail";
import { SessionListPanel } from "./SessionListPanel";
import {
  SESSION_BACK_ROW_CLASS,
  SESSIONS_EMPTY_WORKSPACE_CLASS,
  SESSIONS_PAGE_CLASS,
  SESSIONS_WORKSPACE_CLASS,
} from "./sessions-layout";
import { useSessionArchiveTransfer } from "./useSessionArchiveTransfer";
import "./sessions.css";

export function shouldShowSessionEmptyLanding(
  sessionCount: number,
  query: string,
): boolean {
  return sessionCount === 0 && !query.trim();
}

export function SessionsPage({
  active,
  sessions,
  refresh,
  openChat,
  onNewConversation,
  onSessionMessageCountObserved,
  projectId,
  embedded = false,
}: {
  active: boolean;
  sessions: SessionSummary[];
  refresh: () => void;
  openChat: (sessionId: string) => void;
  onNewConversation: () => void;
  onSessionMessageCountObserved?: (
    sessionId: string,
    messageCount: number,
  ) => void;
  projectId?: string | null;
  embedded?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(sessions[0]?.sessionId ?? "");
  const [selectedSearchSession, setSelectedSearchSession] =
    useState<SessionSummary | null>(null);
  // Narrow layouts show one pane at a time. The toggle is always recorded,
  // but sessions.css only turns it into list/detail navigation below 760px;
  // wider layouts keep both panes visible no matter which was last active.
  const [detailOpen, setDetailOpen] = useState(false);
  const detailRef = useRef<HTMLElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const openDetail = () => {
    setDetailOpen(true);
    requestAnimationFrame(() => {
      // Move focus only when the compact single-pane presentation is active,
      // which is exactly when the back control is rendered visible.
      if (backRef.current?.getClientRects().length) detailRef.current?.focus();
    });
  };
  const returnToList = () => {
    setDetailOpen(false);
    requestAnimationFrame(() => {
      detailRef.current?.ownerDocument
        .querySelector<HTMLButtonElement>(
          '[data-session-row][aria-current="true"]',
        )
        ?.focus();
    });
  };
  const selected =
    sessions.find((session) => session.sessionId === selectedId) ??
    (selectedSearchSession?.sessionId === selectedId
      ? selectedSearchSession
      : undefined) ??
    sessions[0];
  const transfer = useSessionArchiveTransfer({
    active,
    selected,
    projectId,
    refresh,
    openChat,
  });
  const showEmptyLanding =
    active && shouldShowSessionEmptyLanding(sessions.length, query);

  const actions = (
    <>
      <input
        accept=".json,.doolittle.json,application/json"
        aria-label="Choose a Doolittle session archive"
        hidden
        onChange={transfer.importArchive}
        ref={transfer.archiveInputRef}
        type="file"
      />
      {!showEmptyLanding ? (
        <Button
          disabled={!active || transfer.transferring}
          onClick={() => transfer.archiveInputRef.current?.click()}
          size="sm"
          type="button"
          variant="secondary"
        >
          Import archive
        </Button>
      ) : null}
      <Button
        disabled={!active}
        onClick={refresh}
        size="sm"
        type="button"
        variant="secondary"
      >
        Refresh
      </Button>
      <ContextActionTriggerSlot />
    </>
  );

  return (
    <ContextActionMenu
      items={[
        {
          id: "new-conversation",
          label: "New conversation",
          disabled: !active,
          onSelect: onNewConversation,
        },
        {
          id: "import",
          label: "Import conversation archive…",
          disabled: !active || transfer.transferring,
          onSelect: () => transfer.archiveInputRef.current?.click(),
        },
        {
          id: "refresh",
          label: "Refresh history",
          disabled: !active,
          onSelect: refresh,
        },
      ]}
      label="Conversation history actions"
      scopeKey={`history:${projectId ?? "all"}`}
      trigger={
        <ContextActionOverflowTrigger title="Conversation history actions" />
      }
      triggerPlacement="slot"
    >
      <div
        className={SESSIONS_PAGE_CLASS}
        data-sessions-embedded={embedded || undefined}
        data-sessions-page="true"
      >
        {embedded ? (
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-3 py-3">
            <div className="grid gap-1">
              <h2 className="text-[length:var(--text-section)] font-semibold">
                Conversation history
              </h2>
              <p className="text-[length:var(--text-control)] text-[var(--muted)]">
                Review a transcript, then open it in the workspace.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          </header>
        ) : (
          <PageHeader
            eyebrow="Chat"
            title="Conversation history"
            description={
              projectId === null
                ? "Find and reopen conversations outside a project."
                : projectId
                  ? "Find and reopen conversations in this project."
                  : "Find, review, and reopen conversations from your workspace."
            }
            actions={actions}
          />
        )}
        {active && transfer.transferStatus ? (
          <div aria-live="polite" className="notice neutral" role="status">
            {transfer.transferStatus}
          </div>
        ) : null}
        {active && transfer.mutationError ? (
          <div className="inline-error" role="alert">
            {transfer.mutationError}
          </div>
        ) : null}
        {!active ? (
          <OfflineRouteState>
            Saved sessions, transcript details, and transfer actions will be
            available again when the local runtime is ready.
          </OfflineRouteState>
        ) : (
          <div
            className={
              showEmptyLanding
                ? SESSIONS_EMPTY_WORKSPACE_CLASS
                : SESSIONS_WORKSPACE_CLASS
            }
            data-sessions-detail={detailOpen ? "open" : "closed"}
          >
            {showEmptyLanding ? (
              <div
                className="session-empty-landing grid min-h-0 flex-1"
                data-session-empty-landing="true"
              >
                <StateSurface
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <Button onClick={onNewConversation} type="button">
                        New conversation
                      </Button>
                      <Button
                        disabled={transfer.transferring}
                        onClick={() =>
                          transfer.archiveInputRef.current?.click()
                        }
                        type="button"
                        variant="secondary"
                      >
                        Import archive
                      </Button>
                    </div>
                  }
                  kind="empty"
                  title="No saved conversations"
                >
                  Start a conversation, or bring in a portable Doolittle
                  archive.
                </StateSurface>
              </div>
            ) : null}
            {!showEmptyLanding ? (
              <>
                <SessionListPanel
                  active={active}
                  sessions={sessions}
                  projectId={projectId}
                  selectedId={selected?.sessionId ?? ""}
                  onOpenSession={openChat}
                  onQueryChange={setQuery}
                  onSelect={(session) => {
                    setSelectedId(session.sessionId);
                    setSelectedSearchSession(session);
                    openDetail();
                  }}
                />
                <section
                  aria-label="Saved transcript"
                  className="detail-panel sessions-detail-pane @container/sessiondetail [scrollbar-gutter:stable]"
                  ref={detailRef}
                  tabIndex={-1}
                >
                  {!selected ? (
                    <EmptyBlock title="No sessions yet">
                      Your saved conversations will appear here.
                    </EmptyBlock>
                  ) : (
                    <>
                      <div className={SESSION_BACK_ROW_CLASS}>
                        <Button
                          onClick={returnToList}
                          ref={backRef}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <UiIcon icon={ArrowLeft} size="sm" />
                          Back to conversations
                        </Button>
                      </div>
                      <SessionDetail
                        key={selected.sessionId}
                        active={active}
                        onExport={() => void transfer.exportArchive()}
                        onOpenChat={openChat}
                        onRefresh={refresh}
                        onSessionMessageCountObserved={
                          onSessionMessageCountObserved
                        }
                        onSelectSession={(sessionId) => {
                          setSelectedId(sessionId);
                          if (sessionId !== selectedSearchSession?.sessionId) {
                            setSelectedSearchSession(null);
                          }
                          openDetail();
                        }}
                        selected={selected}
                        transferring={transfer.transferring}
                      />
                    </>
                  )}
                </section>
              </>
            ) : null}
          </div>
        )}
      </div>
    </ContextActionMenu>
  );
}
