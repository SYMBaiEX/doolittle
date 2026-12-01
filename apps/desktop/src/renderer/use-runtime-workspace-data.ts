import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BackendState,
  BotConversationScope,
  Project,
  ProjectsResponse,
  RuntimeStatus,
  SessionSummary,
} from "../shared/contracts";
import {
  loadBotSessionCatalog,
  loadLeadSessionPage,
  loadOlderLeadHistory,
  mergeOlderLeadHistory,
} from "./bots/session-catalog";
import type { ToastInput } from "./components/ToastRegion";
import { desktopRequest } from "./lib";
import { confirmedConversationSummary } from "./session-conversation-scope";

/** Confirmed access scope updates an existing row, but never creates history. */
export function mergeConfirmedConversationScope(
  current: readonly SessionSummary[],
  scope: BotConversationScope,
): SessionSummary[] | null {
  const existing = current.find((row) => row.sessionId === scope.sessionId);
  if (!existing) return null;
  const confirmed = confirmedConversationSummary(scope, existing);
  if (
    existing.botId === confirmed.botId &&
    existing.projectId === confirmed.projectId &&
    existing.workspacePath === confirmed.workspacePath &&
    JSON.stringify(existing.projectContext) ===
      JSON.stringify(confirmed.projectContext)
  )
    return null;
  return current.map((row) =>
    row.sessionId === scope.sessionId
      ? confirmedConversationSummary(scope, row)
      : row,
  );
}

/** The first owner-verified nonzero summary creates durable history. */
export function mergePublishedSessionSummary(
  current: readonly SessionSummary[],
  summary: SessionSummary,
): SessionSummary[] | null {
  const matchesOwner = (row: SessionSummary) =>
    row.sessionId === summary.sessionId &&
    row.botId === summary.botId &&
    row.projectId === summary.projectId &&
    row.workspacePath === summary.workspacePath;
  if (
    current.some(
      (row) => row.sessionId === summary.sessionId && !matchesOwner(row),
    )
  )
    return null;
  if (!current.some(matchesOwner)) return [summary, ...current];
  let changed = false;
  const next = current.map((row) => {
    if (!matchesOwner(row) || row.messageCount !== 0) return row;
    changed = true;
    return {
      ...row,
      title: summary.title,
      messageCount: summary.messageCount,
      startedAt: summary.startedAt ?? row.startedAt,
      endedAt: summary.endedAt,
      participants: summary.participants,
      preview: summary.preview,
    };
  });
  return changed ? next : null;
}

export function useRuntimeWorkspaceData(
  pushToast: (toast: ToastInput) => string,
) {
  const [backend, setBackend] = useState<BackendState>({
    phase: "booting",
    message: "Connecting to the local runtime…",
  });
  const [backendGeneration, setBackendGeneration] = useState(0);
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const [projects, setProjects] = useState<Project[]>([]);
  const [globalError, setGlobalError] = useState("");
  const backendPhaseRef = useRef(backend.phase);
  const backendSubscriptionUpdateRef = useRef(0);
  const refreshRequestRef = useRef<AbortController | null>(null);
  const sessionInventoryRevision = useRef(0);
  const mountedRef = useRef(true);
  const cancelRefresh = useCallback(() => {
    refreshRequestRef.current?.abort();
    refreshRequestRef.current = null;
  }, []);
  const applyBackend = useCallback(
    (state: BackendState) => {
      if (backendPhaseRef.current !== state.phase) {
        backendPhaseRef.current = state.phase;
        cancelRefresh();
        // A ready catalog can only describe workers in this runtime generation.
        if (state.phase === "ready")
          setBackendGeneration((current) => current + 1);
      }
      setBackend(state);
    },
    [cancelRefresh],
  );

  const publishConfirmedConversation = useCallback(
    (scope: BotConversationScope) => {
      if (!mountedRef.current) return;
      // Scope confirmation is access state, not history. A host-confirmed but
      // unsent draft must never manufacture a session row; the first runtime
      // summary or inventory refresh after a sent message owns that transition.
      if (!mergeConfirmedConversationScope(sessionsRef.current, scope)) return;
      // An inventory started before this host commit cannot erase or move its row.
      sessionInventoryRevision.current++;
      setSessions((current) => {
        const next = mergeConfirmedConversationScope(current, scope) ?? current;
        sessionsRef.current = next;
        return next;
      });
    },
    [],
  );

  const publishSessionSummary = useCallback((summary: SessionSummary) => {
    if (
      !mountedRef.current ||
      backendPhaseRef.current !== "ready" ||
      !summary.title ||
      !summary.botId ||
      !summary.workspacePath ||
      !summary.messageCount
    )
      return;
    if (!mergePublishedSessionSummary(sessionsRef.current, summary)) return;

    // The first owner-verified nonzero summary is the durability boundary for
    // a previously ephemeral draft. Until this arrives it has no history row.
    sessionInventoryRevision.current++;
    setSessions((current) => {
      const next = mergePublishedSessionSummary(current, summary) ?? current;
      sessionsRef.current = next;
      return next;
    });
  }, []);

  // The inventory is a snapshot: background session activity (automation
  // runs, gateway traffic) appends messages without invalidating it, so a
  // row's count can go stale while the open transcript reads the live
  // server-side total. When a surface observes that fresh total, reconcile
  // the row so both read the same count. Identity-only otherwise.
  const reconcileSessionMessageCount = useCallback(
    (sessionId: string, messageCount: number) => {
      if (!mountedRef.current) return;
      const row = sessionsRef.current.find(
        (entry) => entry.sessionId === sessionId,
      );
      if (!row || row.messageCount === messageCount) return;
      sessionInventoryRevision.current++;
      setSessions((current) => {
        const next = current.map((entry) =>
          entry.sessionId === sessionId ? { ...entry, messageCount } : entry,
        );
        sessionsRef.current = next;
        return next;
      });
    },
    [],
  );

  const refreshRuntimeData = useCallback(
    async (reuseFreshCatalog: boolean) => {
      if (backendPhaseRef.current !== "ready") return false;
      cancelRefresh();
      const request = new AbortController();
      refreshRequestRef.current = request;
      const { signal } = request;
      const sessionRevision = sessionInventoryRevision.current;
      const isCurrent = () =>
        mountedRef.current && request === refreshRequestRef.current;
      setGlobalError("");
      const [status, inventory, projectList] = await Promise.allSettled([
        desktopRequest<RuntimeStatus>(
          "/runtime/status",
          "GET",
          undefined,
          signal,
        ).then((value) => {
          if (isCurrent()) setRuntime(value);
        }),
        loadBotSessionCatalog(
          loadLeadSessionPage(signal),
          sessionsRef.current,
          { generation: backendGeneration, reuseFreshCatalog, signal },
        ).then((result) => {
          if (
            !isCurrent() ||
            sessionRevision !== sessionInventoryRevision.current
          )
            return;
          setSessions(result.sessions);
          const olderHistory =
            result.leadHistoryPage &&
            loadOlderLeadHistory(result.leadHistoryPage, signal, (rows) => {
              if (isCurrent())
                setSessions((current) =>
                  signal.aborted
                    ? current
                    : mergeOlderLeadHistory(current, rows),
                );
            }).catch(() => "Older conversation history could not be loaded.");
          return { warnings: result.warnings, olderHistory };
        }),
        desktopRequest<ProjectsResponse>(
          "/projects?includeArchived=true",
          "GET",
          undefined,
          signal,
        ).then((value) => {
          if (isCurrent()) setProjects(value.projects);
        }),
      ]);
      if (!isCurrent()) return false;
      const sessionResultIsCurrent =
        sessionRevision === sessionInventoryRevision.current;
      const failure = [
        projectList,
        sessionResultIsCurrent ? inventory : null,
        status,
      ].find((result) => result?.status === "rejected");
      const warning =
        sessionResultIsCurrent && inventory.status === "fulfilled"
          ? inventory.value?.warnings?.at(-1)
          : undefined;
      const error =
        warning ??
        (failure?.status === "rejected"
          ? failure.reason instanceof Error
            ? failure.reason.message
            : String(failure.reason)
          : "");
      setGlobalError(error);
      const older =
        inventory.status === "fulfilled"
          ? inventory.value?.olderHistory
          : undefined;
      if (older) {
        void older.then((warning) => {
          if (!isCurrent()) return;
          refreshRequestRef.current = null;
          if (warning) setGlobalError((current) => current || warning);
        });
      } else {
        refreshRequestRef.current = null;
      }
      return !failure && !warning;
    },
    [backendGeneration, cancelRefresh],
  );

  const refreshRuntime = useCallback(
    () => refreshRuntimeData(false),
    [refreshRuntimeData],
  );

  const refreshWithFeedback = useCallback(async () => {
    const succeeded = await refreshRuntime();
    pushToast({
      tone: succeeded ? "success" : "error",
      title: succeeded ? "Workspace refreshed" : "Refresh incomplete",
      message: succeeded
        ? "Runtime and conversation state are up to date."
        : "Some local runtime data could not be loaded.",
    });
  }, [pushToast, refreshRuntime]);

  const restartRuntime = useCallback(async () => {
    try {
      const subscriptionRevision = backendSubscriptionUpdateRef.current;
      const next = await window.doolittle.retryBackend();
      if (!mountedRef.current) return;
      if (subscriptionRevision === backendSubscriptionUpdateRef.current)
        applyBackend(next);
      pushToast({
        tone: next.phase === "ready" ? "success" : "warning",
        title:
          next.phase === "ready"
            ? "Runtime restarted"
            : "Runtime still offline",
        message: next.message,
      });
    } catch (error) {
      pushToast({
        tone: "error",
        title: "Runtime restart failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [applyBackend, pushToast]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelRefresh();
    };
  }, [cancelRefresh]);

  useEffect(() => {
    let disposed = false;
    const subscriptionUpdateAtStart = backendSubscriptionUpdateRef.current;
    const applyInitial = (state: BackendState) => {
      if (
        !disposed &&
        backendSubscriptionUpdateRef.current === subscriptionUpdateAtStart
      ) {
        applyBackend(state);
      }
    };
    const detach = window.doolittle.onBackendState((state) => {
      backendSubscriptionUpdateRef.current += 1;
      applyBackend(state);
    });
    void window.doolittle.getBackendState().then(applyInitial, () => {
      applyInitial({
        phase: "degraded",
        message: "The desktop could not connect to the local runtime.",
      });
    });
    return () => {
      disposed = true;
      detach();
    };
  }, [applyBackend]);

  useEffect(() => {
    if (backend.phase === "ready") {
      void refreshRuntimeData(true);
    } else {
      setRuntime(null);
    }
  }, [backend.phase, refreshRuntimeData]);

  return {
    backend,
    backendGeneration,
    globalError,
    projects,
    publishConfirmedConversation,
    publishSessionSummary,
    reconcileSessionMessageCount,
    refreshRuntime,
    refreshWithFeedback,
    restartRuntime,
    runtime,
    sessions,
    setProjects,
    setSessions,
  };
}
