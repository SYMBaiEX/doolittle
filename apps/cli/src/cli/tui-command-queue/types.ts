import type { AppLogger } from "@doolittle/agent/logging/logger";
import type { AppContext } from "@doolittle/agent/runtime/bootstrap";
import type {
  CliExecutionHooks,
  CliExecutionResult,
  CliState,
} from "../execution/index";
import type { ResponseTranscriptEntry } from "../transcript-renderer/index";

export interface TuiCommandQueueState {
  busy: boolean;
  queueDepth: number;
  activeTurnAbortController: AbortController | null;
  exitAfterTurnCancellation: boolean;
  requestedExitCode: number;
  screenDestroyed: boolean;
}

export interface TuiCommandQueueOptions {
  context: AppContext;
  state: CliState;
  logger: AppLogger;
  queueState: TuiCommandQueueState;
  executeInput: (
    line: string,
    context: AppContext,
    state: CliState,
    hooks?: CliExecutionHooks,
  ) => Promise<CliExecutionResult>;
  isConversationalInput: (text: string) => boolean;
  appendActivity: (
    kind: string,
    message: string,
    tone: CliExecutionResult["tone"],
  ) => void;
  getLiveResponse: () => ResponseTranscriptEntry | undefined;
  setLiveResponse: (
    label: string,
    body: string,
    options?: { kind?: ResponseTranscriptEntry["kind"]; pending?: boolean },
  ) => void;
  pushResponseEntry: (
    label: string,
    body: string,
    options?: {
      elapsed?: string;
      captureToolTrace?: boolean;
      kind?: ResponseTranscriptEntry["kind"];
      tone?: ResponseTranscriptEntry["tone"];
      status?: ResponseTranscriptEntry["status"];
      runId?: ResponseTranscriptEntry["runId"];
    },
  ) => void;
  pushNotice: (kind: "context" | "skills" | "status", message: string) => void;
  scheduleRefreshPanels: (delayMs?: number) => void;
  syncThemeFromSettings: () => Promise<void>;
  startBusySpinner: () => void;
  stopBusySpinner: () => void;
  focusProcessingSurface: () => void;
  refreshPanels: () => Promise<void>;
  flushDeferredForeignActivity: () => void;
  resetInputAfterQueue: () => void;
  restoreInputAfterRun: () => Promise<void>;
  handleEmptyQueueSubmit: () => void;
  onRecoveryFailure: (error: unknown) => void;
  destroyScreen: () => void;
  requestExit: (exitCode?: number) => void;
}

export interface TuiCommandQueueController {
  queueCommand(line: string): void;
  historyBack(): string | undefined;
  historyForward(): string | undefined;
  hasHistory(): boolean;
}
