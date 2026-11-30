import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const transcriptStyles = readFileSync(
  join(process.cwd(), "apps/desktop/src/renderer/chat/chat-transcript.css"),
  "utf8",
);

function cssBlock(selector: string) {
  const match = transcriptStyles.match(
    new RegExp(`${selector.replaceAll(".", "\\.")}\\s*\\{(?<body>[^}]*)\\}`),
  );
  if (!match?.groups?.body) {
    throw new Error(`Missing stylesheet block for ${selector}`);
  }
  return match.groups.body;
}

it("constrains transcript grid items to the narrow conversation inline size", () => {
  // CSS grid otherwise creates an implicit auto column sized by the widest
  // markdown/table/tool-output child, which overflows a narrow transcript.
  expect(cssBlock(".chat-turn-content")).toContain(
    "grid-template-columns: minmax(0, 1fr);",
  );
});
