import type { CliExecutionResult } from "../execution/index";
import { executeCliInput, getCliErrorMessage } from "../execution/index";
import {
  createCliRunEvidenceStore,
  projectCliRunEvidence,
} from "../run-evidence";
import { currentSessionElapsed } from "../shell-chrome";
import type { ResponseTranscriptEntry } from "../transcript-renderer/index";
import { defaultNowStamp, isConversationalInput } from "./render";
import type { PlainCliLoopOptions, PlainCliLoopResult } from "./types";

function resolveInputEntry(line: string, at: string): ResponseTranscriptEntry {
  const kind: ResponseTranscriptEntry["kind"] = isConversationalInput(line)
    ? "user"
    : line.startsWith("!")
      ? "shell"
      : "command";

  return {
    label: kind === "user" ? "You" : kind === "shell" ? "Shell" : "Command",
    body: line,
    at,
    kind,
  };
}

function resolveResultEntryKind(
  line: string,
  tone: CliExecutionResult["tone"],
): ResponseTranscriptEntry["kind"] {
  if (tone === "agent") {
    return "assistant";
  }
  if (line.startsWith("!")) {
    return "shell";
  }
  if (line.startsWith("/")) {
    return "command";
  }
  return "assistant";
}

function resolveResultLabel(
  line: string,
  agentName: string,
  tone: CliExecutionResult["tone"],
): string {
  if (tone === "agent") {
    return agentName;
  }
  if (line.startsWith("!")) {
    return "Shell";
  }
  if (line.startsWith("/")) {
    return "Command Result";
  }
  return agentName;
}

export async function processPlainCliLine(
  options: PlainCliLoopOptions,
): Promise<PlainCliLoopResult> {
  const {
    context,
    state,
    interactiveShell,
    line,
    responseHistory,
    executionState,
    pushPlainEntry,
    persistTranscript,
    nowStamp = defaultNowStamp,
    executeInput = executeCliInput,
    getElapsed = currentSessionElapsed,
    getErrorText = getCliErrorMessage,
  } = options;

  responseHistory.push(resolveInputEntry(line, nowStamp()));
  persistTranscript(responseHistory);

  const runEvidence = createCliRunEvidenceStore();
  const unsubscribeRunUpdates = context.services.runController.onUpdate(
    (event) => {
      if (event.sessionId === state.activeSessionId) runEvidence.capture(event);
    },
  );

  try {
    executionState.activeTurnAbortController = new AbortController();
    const result = await executeInput(line, context, state, {
      abortSignal: executionState.activeTurnAbortController.signal,
    });
    if (result.text) {
      const at = nowStamp();
      const evidence = result.runId ? runEvidence.get(result.runId) : undefined;
      const structured = evidence
        ? projectCliRunEvidence({
            evidence,
            body: result.text,
            createdAt: at,
            error: result.status === "failed",
          })
        : undefined;
      pushPlainEntry(
        {
          label: resolveResultLabel(
            line,
            context.config.agentName,
            result.tone,
          ),
          body: result.text,
          at,
          elapsed: getElapsed(context, state.activeSessionId),
          kind: resolveResultEntryKind(line, result.tone),
          tone: result.tone,
          status: result.status,
          ...(result.runId ? { runId: result.runId } : {}),
          ...(structured?.parts ? { parts: structured.parts } : {}),
          ...(structured?.sources ? { sources: structured.sources } : {}),
        },
        result.tone,
      );
    }
    return {
      shouldExit: !interactiveShell || result.shouldExit === true,
    };
  } catch (error) {
    pushPlainEntry(
      {
        label: "Error",
        body: getErrorText(error),
        at: nowStamp(),
        elapsed: getElapsed(context, state.activeSessionId),
        kind: "system",
        tone: "error",
        status: "failed",
      },
      "error",
    );
    return { shouldExit: false };
  } finally {
    unsubscribeRunUpdates();
    executionState.activeTurnAbortController = null;
    executionState.turnCancellationPending = false;
  }
}
