import { decorateLiveActivity } from "../activity-chrome";
import {
  createCliRunEvidenceStore,
  projectCliRunEvidence,
} from "../run-evidence";
import type { ResponseTranscriptEntry } from "../transcript-renderer/index";
import { exportTranscriptArtifact } from "./export";
import { nowStamp, resolveTranscriptEntryKind } from "./labels";
import { baseLiveLabel, buildLiveResponse } from "./live-response";
import { renderTranscriptPane } from "./rendering";
import type { TuiTranscriptController, TuiTranscriptOptions } from "./types";

export function createTuiTranscriptController(
  options: TuiTranscriptOptions,
): TuiTranscriptController {
  const responseHistory: ResponseTranscriptEntry[] = [];
  const runEvidence = createCliRunEvidenceStore();
  let liveResponse: ResponseTranscriptEntry | undefined;
  let liveToolTrail: string[] = [];
  let expandBodies = false;

  const renderResponsePane = () => {
    renderTranscriptPane({
      responsePane: options.responsePane,
      responseHistory,
      liveResponse,
      transcriptExportPath: options.transcriptExportPath,
      expandBodies,
    });
  };

  const withStructuredEvidence = (
    entry: ResponseTranscriptEntry,
    runId: string | undefined,
  ): ResponseTranscriptEntry => {
    if (!runId) return entry;
    const evidence = runEvidence.get(runId);
    if (!evidence) return { ...entry, runId };
    const projection = projectCliRunEvidence({
      evidence,
      body: entry.body,
      createdAt: entry.at,
      pending: entry.pending,
      error: entry.status === "failed",
    });
    return {
      ...entry,
      runId,
      parts: projection.parts,
      ...(projection.sources ? { sources: projection.sources } : {}),
    };
  };

  options.responsePane.key?.(["+"], () => {
    if (options.responsePane.focused === false) {
      return;
    }
    expandBodies = !expandBodies;
    renderResponsePane();
    options.scheduleRefreshPanels(0);
  });

  const setLiveResponse = (
    label: string,
    body: string,
    next?: { kind?: ResponseTranscriptEntry["kind"]; pending?: boolean },
  ) => {
    const built = buildLiveResponse({
      label,
      body,
      liveToolTrail,
      options,
      kind: next?.kind,
      pending: next?.pending,
    });
    liveResponse = withStructuredEvidence(built, liveResponse?.runId);
    renderResponsePane();
  };

  const refreshLiveResponse = () => {
    if (!liveResponse) {
      return;
    }
    setLiveResponse(
      baseLiveLabel(options.context.config.agentName, liveResponse.kind),
      liveResponse.body,
      {
        kind: liveResponse.kind,
        pending: liveResponse.pending,
      },
    );
  };

  return {
    exportTranscript() {
      void exportTranscriptArtifact({
        transcriptExportPath: options.transcriptExportPath,
        responseHistory,
        liveResponse,
        appendActivity: options.appendActivity,
        pushNotice: options.pushNotice,
        scheduleRefreshPanels: options.scheduleRefreshPanels,
        canCopyToClipboard: options.canCopyToClipboard,
      });
    },
    pushResponseEntry(label, body, entryOptions) {
      // Entries are retained for the whole session: the transcript export and
      // viewport scrollback must both reach back to the first message. The
      // previous 48-entry splice silently destroyed older history everywhere.
      const captureToolTrace = entryOptions?.captureToolTrace !== false;
      const toolTrace =
        captureToolTrace && liveToolTrail.length > 0
          ? [...liveToolTrail]
          : undefined;
      const entry = withStructuredEvidence(
        {
          label,
          body,
          at: nowStamp(),
          elapsed: entryOptions?.elapsed,
          kind: entryOptions?.kind ?? resolveTranscriptEntryKind(label),
          tone: entryOptions?.tone,
          status: entryOptions?.status,
          toolTrace,
        },
        entryOptions?.runId,
      );
      responseHistory.push(entry);
      if (entryOptions?.runId) runEvidence.clear(entryOptions.runId);
      if (captureToolTrace) {
        liveToolTrail = [];
        liveResponse = undefined;
      }
      renderResponsePane();
    },
    setLiveResponse,
    pushLiveToolEvent(detail) {
      const nextLine = decorateLiveActivity(detail);
      if (liveToolTrail.at(-1) === nextLine) {
        return;
      }
      liveToolTrail.push(nextLine);
      refreshLiveResponse();
    },
    pushLiveRunEvent(event) {
      if (event.sessionId !== options.state.activeSessionId) return;
      runEvidence.capture(event);
      if (!liveResponse) return;
      if (liveResponse.runId && liveResponse.runId !== event.run.runId) return;
      liveResponse = withStructuredEvidence(liveResponse, event.run.runId);
      renderResponsePane();
    },
    refreshLiveResponse,
    resetResponses() {
      responseHistory.length = 0;
      liveResponse = undefined;
      liveToolTrail = [];
      runEvidence.reset();
      renderResponsePane();
    },
    clearLiveResponse() {
      liveResponse = undefined;
    },
    getLiveResponse() {
      return liveResponse;
    },
  };
}
