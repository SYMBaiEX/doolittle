import {
  type ChatPresentationPart,
  presentChatMessage,
  retainRunEvents,
  runEventKey,
  type SourceReference,
} from "@doolittle/chat-presentation";
import type { RunUpdateEvent } from "@doolittle/contracts/run";

const MAX_RETAINED_EVIDENCE_RUNS = 8;

export interface CliRunEvidence {
  runId: string;
  latest: RunUpdateEvent;
  events: RunUpdateEvent[];
}

export interface CliStructuredRunEvidence {
  parts: ChatPresentationPart[];
  sources?: SourceReference[];
}

export interface CliRunEvidenceStore {
  capture(event: RunUpdateEvent): void;
  get(runId?: string): CliRunEvidence | undefined;
  latestRunId(): string | undefined;
  clear(runId: string): void;
  reset(): void;
}

/**
 * Bounded immutable capture of runtime evidence. Events are admitted before
 * any terminal formatting policy decides whether they deserve a visible line.
 */
export function createCliRunEvidenceStore(
  maxRuns = MAX_RETAINED_EVIDENCE_RUNS,
): CliRunEvidenceStore {
  const eventsByRun = new Map<string, RunUpdateEvent[]>();
  const latestByRun = new Map<string, RunUpdateEvent>();
  let activeRunId: string | undefined;

  return {
    capture(event) {
      const runId = event.run.runId;
      const prior = eventsByRun.get(runId) ?? [];
      const key = runEventKey(event);
      const retained = prior.some((existing) => runEventKey(existing) === key)
        ? prior
        : retainRunEvents([...prior, event]);
      // Refresh insertion order so the active run is the last candidate for
      // bounded eviction even when a long run interleaves with shorter ones.
      eventsByRun.delete(runId);
      eventsByRun.set(runId, retained);
      latestByRun.set(runId, event);
      activeRunId = runId;

      while (eventsByRun.size > maxRuns) {
        const oldest = eventsByRun.keys().next().value;
        if (!oldest || oldest === activeRunId) break;
        eventsByRun.delete(oldest);
        latestByRun.delete(oldest);
      }
    },
    get(runId = activeRunId) {
      if (!runId) return undefined;
      const latest = latestByRun.get(runId);
      const events = eventsByRun.get(runId);
      if (!latest || !events?.length) return undefined;
      return { runId, latest, events: [...events] };
    },
    latestRunId() {
      return activeRunId;
    },
    clear(runId) {
      eventsByRun.delete(runId);
      latestByRun.delete(runId);
      if (activeRunId === runId) activeRunId = undefined;
    },
    reset() {
      eventsByRun.clear();
      latestByRun.clear();
      activeRunId = undefined;
    },
  };
}

/** Project captured run evidence into the additive platform-neutral part carrier. */
export function projectCliRunEvidence(input: {
  evidence: CliRunEvidence;
  body: string;
  createdAt: string;
  pending?: boolean;
  error?: boolean;
}): CliStructuredRunEvidence {
  const presentation = presentChatMessage(
    {
      id: `assistant:${input.evidence.runId}`,
      runId: input.evidence.runId,
      role: "assistant",
      content: input.body,
      createdAt: input.createdAt,
      ...(input.pending ? { pending: true } : {}),
      ...(input.error ? { error: true } : {}),
    },
    {
      latest: input.evidence.latest,
      events: input.evidence.events,
    },
  );
  return {
    parts: presentation.parts,
    ...(presentation.sources?.length ? { sources: presentation.sources } : {}),
  };
}
