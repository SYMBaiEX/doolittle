import type { SessionSearchHit, SessionSummary } from "../../shared/contracts";

export interface SessionSearchEntry {
  session: SessionSummary;
  messageMatch?: SessionSearchHit;
  /** The compact hit is useful evidence but lacks the inventory row's totals. */
  inventoryMissing?: boolean;
}

/**
 * Conversation history is shown for one bot at a time. Unsaved local drafts do
 * not carry an owner yet, so ownership is inferred only from persisted rows;
 * mixed persisted owners disable cross-owner search rather than silently
 * searching the default worker.
 */
export function conversationSearchOwner(
  sessions: readonly SessionSummary[],
): string | undefined {
  const owners = new Set<string>();
  for (const session of sessions) {
    if (session.botId) owners.add(session.botId);
  }
  return owners.size === 1 ? [...owners][0] : undefined;
}

function localSessionMatch(session: SessionSummary, query: string): boolean {
  return [
    session.title,
    session.sessionId,
    (session.preview ?? []).join(" "),
  ].some((value) => (value ?? "").toLowerCase().includes(query));
}

function fallbackSearchSession(hit: SessionSearchHit): SessionSummary {
  return {
    botId: hit.botId,
    sessionId: hit.sessionId,
    projectId: hit.projectId,
    // A hit proves at least one persisted message, but the compact search
    // contract does not carry the session total. The transcript/detail read
    // replaces this lower bound with the authoritative count.
    messageCount: 1,
    endedAt: hit.createdAt,
    participants: [],
    preview: [],
  };
}

/**
 * Title/id/preview matches come from the loaded inventory; full-text hits come
 * from the runtime index. Keep both instead of letting either source erase the
 * other, and retain the hit text as evidence rather than pretending it is the
 * conversation title.
 */
export function mergeSessionSearchEntries({
  sessions,
  hits = [],
  query,
}: {
  sessions: readonly SessionSummary[];
  hits?: readonly SessionSearchHit[];
  query: string;
}): SessionSearchEntry[] {
  const normalized = query.trim().toLowerCase();
  const entries = new Map<string, SessionSearchEntry>();
  const sessionById = new Map(
    sessions.map((session) => [session.sessionId, session]),
  );

  for (const session of sessions) {
    if (normalized && !localSessionMatch(session, normalized)) continue;
    if (!entries.has(session.sessionId))
      entries.set(session.sessionId, { session });
  }

  if (!normalized) return [...entries.values()];

  const seenHits = new Set<string>();
  for (const hit of hits) {
    if (!hit.sessionId || seenHits.has(hit.sessionId)) continue;
    seenHits.add(hit.sessionId);
    const existing = entries.get(hit.sessionId);
    if (existing) {
      existing.messageMatch ??= hit;
      continue;
    }
    const inventorySession = sessionById.get(hit.sessionId);
    entries.set(hit.sessionId, {
      session: inventorySession ?? fallbackSearchSession(hit),
      messageMatch: hit,
      inventoryMissing: !inventorySession,
    });
  }

  return [...entries.values()];
}
