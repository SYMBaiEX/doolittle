import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  AttachmentReadError,
  readManagedAttachment,
} from "../../apps/desktop/src/main/attachment-read";

let dataDir: string;

beforeEach(() => {
  dataDir = realpathSync(mkdtempSync(join(tmpdir(), "doolittle-attach-read-")));
  mkdirSync(join(dataDir, "attachments"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function fixture(
  bytes: Buffer,
  options: { sha256?: string; storedName?: string } = {},
) {
  const id = randomUUID();
  const storedName = options.storedName ?? `${id}.txt`;
  writeFileSync(join(dataDir, "attachments", storedName), bytes);
  const metadata = {
    version: 1,
    id,
    name: "notes.txt",
    kind: "document",
    mimeType: "text/plain",
    sizeBytes: bytes.byteLength,
    sha256: options.sha256 ?? createHash("sha256").update(bytes).digest("hex"),
    storedName,
    createdAt: new Date().toISOString(),
  };
  writeFileSync(
    join(dataDir, "attachments", `${id}.meta.json`),
    `${JSON.stringify(metadata)}\n`,
  );
  return { id, storedName };
}

it("reads a verified managed attachment", async () => {
  const bytes = Buffer.from("hello attachment", "utf8");
  const { id } = fixture(bytes);
  const result = await readManagedAttachment(dataDir, id);
  expect(result.descriptor.id).toBe(id);
  expect(result.descriptor.name).toBe("notes.txt");
  expect(result.bytes.equals(bytes)).toBe(true);
});

it("rejects an invalid attachment id before touching storage", async () => {
  await expect(
    readManagedAttachment(dataDir, "../etc/passwd"),
  ).rejects.toBeInstanceOf(AttachmentReadError);
  await expect(
    readManagedAttachment(dataDir, randomUUID().toUpperCase()),
  ).rejects.toMatchObject({ code: "invalid_request" });
});

it("reports missing attachments as not found", async () => {
  await expect(
    readManagedAttachment(dataDir, randomUUID()),
  ).rejects.toMatchObject({ code: "not_found" });
});

it("refuses bytes whose digest no longer matches the sidecar", async () => {
  const bytes = Buffer.from("original", "utf8");
  const { id } = fixture(bytes, {
    sha256: createHash("sha256").update(Buffer.from("tampered")).digest("hex"),
  });
  await expect(readManagedAttachment(dataDir, id)).rejects.toMatchObject({
    code: "integrity_failed",
  });
});

it("refuses a payload larger than the sidecar size bound", async () => {
  const bytes = Buffer.from("small", "utf8");
  const { id, storedName } = fixture(bytes);
  // Grow the payload after import; the bounded read must not admit it.
  writeFileSync(join(dataDir, "attachments", storedName), Buffer.alloc(64));
  await expect(readManagedAttachment(dataDir, id)).rejects.toMatchObject({
    code: "integrity_failed",
  });
});

it("rejects metadata pointing at a symlink escaping the store", async () => {
  const bytes = Buffer.from("x", "utf8");
  const { id } = fixture(bytes);
  const outside = join(dataDir, "outside.txt");
  writeFileSync(outside, "secret");
  rmSync(join(dataDir, "attachments", `${id}.txt`));
  symlinkSync(outside, join(dataDir, "attachments", `${id}.txt`));
  await expect(readManagedAttachment(dataDir, id)).rejects.toMatchObject({
    code: "invalid_metadata",
  });
});

it("rejects corrupt metadata", async () => {
  const id = randomUUID();
  writeFileSync(join(dataDir, "attachments", `${id}.meta.json`), "not json");
  await expect(readManagedAttachment(dataDir, id)).rejects.toMatchObject({
    code: "invalid_metadata",
  });
});
