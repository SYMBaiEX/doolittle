import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { importAttachmentContents } from "../../apps/desktop/src/main/attachment-import";
import { validateChatAttachmentImportRequest } from "../../apps/desktop/src/main/ipc/ipc-validation";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "doolittle-composer-import-"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

it("imports renderer-supplied bytes into the verified managed attachment store", () => {
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02,
  ]);
  const [attachment] = importAttachmentContents(
    [{ name: "clipboard.png", bytes: pngBytes }],
    dataDir,
  );

  expect(attachment).toMatchObject({
    name: "clipboard.png",
    kind: "image",
    mimeType: "image/png",
    sizeBytes: pngBytes.byteLength,
  });
  const storedPath = join(dataDir, "attachments", `${attachment.id}.png`);
  expect(readFileSync(storedPath)).toEqual(Buffer.from(pngBytes));
  const metadata = JSON.parse(
    readFileSync(
      join(dataDir, "attachments", `${attachment.id}.meta.json`),
      "utf8",
    ),
  );
  expect(metadata).toMatchObject({
    id: attachment.id,
    sha256: attachment.sha256,
    storedName: `${attachment.id}.png`,
    version: 1,
  });
});

it("uses text extensions only after UTF-8 validation and rejects opaque binaries", () => {
  const [document] = importAttachmentContents(
    [{ name: "notes.md", bytes: new TextEncoder().encode("# Notes\n") }],
    dataDir,
  );
  expect(document).toMatchObject({
    kind: "document",
    mimeType: "text/markdown",
  });

  expect(() =>
    importAttachmentContents(
      [{ name: "opaque.bin", bytes: new Uint8Array([0, 1, 2, 3]) }],
      dataDir,
    ),
  ).toThrow(/not a supported image, document, audio, or video file/u);
});

it("validates renderer attachment import requests before main-process import", () => {
  const bytes = new Uint8Array([0x68, 0x69]);
  expect(
    validateChatAttachmentImportRequest({
      botId: "default",
      files: [{ name: "hi.txt", bytes }],
    }),
  ).toEqual({
    botId: "default",
    files: [{ name: "hi.txt", bytes }],
  });

  expect(() => validateChatAttachmentImportRequest({ files: [] })).toThrow(
    /Select between 1 and 8 attachments/u,
  );
  expect(() =>
    validateChatAttachmentImportRequest({
      files: [{ name: "hi.txt", bytes: [0x68] }],
    }),
  ).toThrow(/content .* is invalid/u);
});
