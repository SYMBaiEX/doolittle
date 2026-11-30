import { describe, expect, it } from "vitest";
import {
  conversationSearchOwner,
  mergeSessionSearchEntries,
} from "../../apps/desktop/src/renderer/sessions/session-search";
import type {
  SessionSearchHit,
  SessionSummary,
} from "../../apps/desktop/src/shared/contracts";

function session(
  sessionId: string,
  fields: Partial<SessionSummary> = {},
): SessionSummary {
  return {
    sessionId,
    title: sessionId,
    participants: [],
    messageCount: 2,
    preview: [],
    ...fields,
  };
}

function hit(
  sessionId: string,
  text: string,
  fields: Partial<SessionSearchHit> = {},
): SessionSearchHit {
  return {
    sessionId,
    createdAt: "2026-11-20T00:00:00.000Z",
    role: "assistant",
    text,
    ...fields,
  };
}

describe("conversation session search merging", () => {
  it("uses the sole persisted owner and ignores unsaved unowned drafts", () => {
    expect(
      conversationSearchOwner([
        session("draft", { botId: undefined, messageCount: 0 }),
        session("owned-a", { botId: "bot-named" }),
        session("owned-b", { botId: "bot-named" }),
      ]),
    ).toBe("bot-named");
    expect(
      conversationSearchOwner([
        session("owned-a", { botId: "bot-a" }),
        session("owned-b", { botId: "bot-b" }),
      ]),
    ).toBeUndefined();
  });

  it("keeps title matches alongside independent full-text message hits", () => {
    const titleMatch = session("title-match", {
      botId: "bot-a",
      title: "Marigold migration plan",
    });
    const contentMatch = session("content-match", {
      botId: "bot-a",
      title: "Release checklist",
      messageCount: 9,
    });
    const entries = mergeSessionSearchEntries({
      sessions: [titleMatch, contentMatch, session("unrelated")],
      query: "marigold",
      hits: [hit("content-match", "the marigold rollback evidence")],
    });

    expect(entries.map((entry) => entry.session.sessionId)).toEqual([
      "title-match",
      "content-match",
    ]);
    expect(entries[0]?.messageMatch).toBeUndefined();
    expect(entries[1]?.session).toMatchObject({
      title: "Release checklist",
      messageCount: 9,
    });
    expect(entries[1]?.inventoryMissing).toBe(false);
    expect(entries[1]?.messageMatch?.text).toBe(
      "the marigold rollback evidence",
    );
  });

  it("annotates a session that matches both locally and in persisted messages", () => {
    const entries = mergeSessionSearchEntries({
      sessions: [session("both", { title: "Marigold title" })],
      query: "marigold",
      hits: [hit("both", "marigold message body")],
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.session.title).toBe("Marigold title");
    expect(entries[0]?.messageMatch?.text).toBe("marigold message body");
  });

  it("dedupes repeated hits and does not turn an unknown hit excerpt into a title", () => {
    const entries = mergeSessionSearchEntries({
      sessions: [],
      query: "marigold",
      hits: [
        hit("outside-inventory", "first marigold excerpt", {
          botId: "bot-a",
          projectId: "project-a",
        }),
        hit("outside-inventory", "second marigold excerpt"),
      ],
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]?.session).toMatchObject({
      sessionId: "outside-inventory",
      botId: "bot-a",
      projectId: "project-a",
      messageCount: 1,
    });
    expect(entries[0]?.session.title).toBeUndefined();
    expect(entries[0]?.inventoryMissing).toBe(true);
    expect(entries[0]?.messageMatch?.text).toBe("first marigold excerpt");
  });

  it("returns the inventory unchanged when there is no query", () => {
    const rows = [session("a"), session("b")];
    expect(
      mergeSessionSearchEntries({ sessions: rows, query: " " }).map(
        (entry) => entry.session,
      ),
    ).toEqual(rows);
  });
});
