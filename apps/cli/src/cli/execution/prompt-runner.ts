import type { AppContext } from "@doolittle/agent/runtime/bootstrap";
import {
  formatRunEvent,
  getRunElapsedMs,
  shouldRenderRunEvent,
} from "@doolittle/agent/runtime/run-progress";
import {
  createCliRunEvidenceStore,
  projectCliRunEvidence,
} from "../run-evidence";
import { executeCliInput } from "./dispatch";
import {
  type CliExecutionResult,
  type CliPromptEventHandlers,
  type CliPromptRunOptions,
  type CliState,
  createCliSessionId,
  getCliErrorMessage,
  getCliResultStatus,
} from "./types";

export async function runCliPrompt(
  context: AppContext,
  line: string,
  options?: CliPromptRunOptions,
): Promise<CliExecutionResult> {
  const state: CliState = {
    activeSessionId: options?.sessionId ?? createCliSessionId("cli"),
    notices: [],
  };
  return executeCliInput(line, context, state, {
    abortSignal: options?.abortSignal,
  });
}

export async function runCliPromptWithEvents(
  context: AppContext,
  line: string,
  handlers?: CliPromptEventHandlers,
  options?: CliPromptRunOptions & { abortSignal?: AbortSignal },
): Promise<{ result: CliExecutionResult; sessionId: string }> {
  const state: CliState = {
    activeSessionId: options?.sessionId ?? createCliSessionId("cli"),
    notices: [],
  };
  let previousResponse = "";
  let latestRunElapsedMs: number | undefined;
  const pendingCodingVerificationWrites: Promise<void>[] = [];
  let codingVerificationWriteFailed = false;
  let codingVerificationWriteError: unknown;
  const command = line.trim();

  await handlers?.onEvent?.({
    type: "start",
    timestamp: new Date().toISOString(),
    sessionId: state.activeSessionId,
    command,
  });

  const runEvidence = createCliRunEvidenceStore();
  const unsubscribeRunUpdates = context.services.runController.onUpdate(
    async (event) => {
      if (event.sessionId !== state.activeSessionId) {
        return;
      }
      runEvidence.capture(event);
      if (!shouldRenderRunEvent(event.run.progressMode, event)) {
        return;
      }
      const detail = formatRunEvent(event, 120);
      if (!detail) {
        return;
      }
      latestRunElapsedMs = getRunElapsedMs(event.run);
      await handlers?.onEvent?.({
        type: "run",
        timestamp: new Date().toISOString(),
        runEventType: event.type,
        detail,
        runId: event.run.runId,
        runEvent: event,
      });
    },
  );
  const verificationOptedIn =
    options?.codingVerificationReceipts === true &&
    process.env.DOOLITTLE_EVAL_CODING_VERIFICATION === "true";
  let unsubscribeCodingVerification: (() => void) | undefined;
  if (verificationOptedIn) {
    unsubscribeCodingVerification =
      context.services.runController.onRuntimeCodingVerification?.((event) => {
        const currentRun = context.services.runController.getByRoomId(
          event.roomId,
        );
        if (
          event.sessionId !== state.activeSessionId ||
          !currentRun ||
          currentRun.source !== "cli" ||
          currentRun.runId !== event.runId ||
          currentRun.roomId !== event.roomId ||
          currentRun.sessionId !== event.sessionId
        )
          return;
        pendingCodingVerificationWrites.push(
          Promise.resolve()
            .then(() => handlers?.onEvent?.(event.receipt))
            .then(() => undefined)
            .catch((error: unknown) => {
              codingVerificationWriteFailed = true;
              codingVerificationWriteError = error;
            }),
        );
      });
  }

  try {
    const result = await executeCliInput(line, context, state, {
      abortSignal: options?.abortSignal,
      onNotice: async (notice) => {
        await handlers?.onEvent?.({
          type: "notice",
          timestamp: new Date().toISOString(),
          kind: notice.kind,
          message: notice.message,
        });
      },
      onResponseProgress: async ({ response }) => {
        const delta = response.startsWith(previousResponse)
          ? response.slice(previousResponse.length)
          : response;
        previousResponse = response;
        await handlers?.onEvent?.({
          type: "progress",
          timestamp: new Date().toISOString(),
          phase: "model",
          chunk: delta,
          response,
          delta,
        });
      },
    });
    unsubscribeCodingVerification?.();
    unsubscribeCodingVerification = undefined;
    await Promise.all(pendingCodingVerificationWrites);
    if (codingVerificationWriteFailed) throw codingVerificationWriteError;
    const evidence = result.runId ? runEvidence.get(result.runId) : undefined;
    const structured = evidence
      ? projectCliRunEvidence({
          evidence,
          body: result.text,
          createdAt: new Date().toISOString(),
          error: result.status === "failed",
        })
      : undefined;
    await handlers?.onEvent?.({
      type: "result",
      timestamp: new Date().toISOString(),
      text: result.text,
      tone: result.tone ?? "info",
      shouldExit: result.shouldExit ?? false,
      ...(result.runId ? { runId: result.runId } : {}),
      ...(structured?.parts ? { parts: structured.parts } : {}),
      ...(structured?.sources ? { sources: structured.sources } : {}),
    });
    await handlers?.onEvent?.({
      type: "completed",
      timestamp: new Date().toISOString(),
      status: getCliResultStatus(result, options?.abortSignal),
      elapsedMs: latestRunElapsedMs,
      ...(result.runId ? { runId: result.runId } : {}),
    });
    return {
      result,
      sessionId: state.activeSessionId,
    };
  } catch (error) {
    // Runtime receipt callbacks are queued so they cannot block the Eliza
    // event bus. Stop admission, then drain before terminal frames even when
    // prompt execution rejects, preserving JSON-stream event ordering.
    unsubscribeCodingVerification?.();
    unsubscribeCodingVerification = undefined;
    await Promise.all(pendingCodingVerificationWrites);
    const message = getCliErrorMessage(error);
    await handlers?.onEvent?.({
      type: "error",
      timestamp: new Date().toISOString(),
      message,
    });
    await handlers?.onEvent?.({
      type: "completed",
      timestamp: new Date().toISOString(),
      status: options?.abortSignal?.aborted === true ? "cancelled" : "failed",
      elapsedMs: latestRunElapsedMs,
    });
    throw error;
  } finally {
    unsubscribeRunUpdates();
    unsubscribeCodingVerification?.();
  }
}
