import { createHash, subtle } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { readRegularFile } from "@doolittle/storage";
import type { ManagedAttachmentDescriptor } from "./attachment-import";
import { hasFilenameControlCharacters } from "./ipc/input-validation";

const MAX_SIDECAR_BYTES = 16 * 1024;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_ATTACHMENT_NAME_LENGTH = 180;
const MAX_MIME_TYPE_LENGTH = 127;
const ASYNC_HASH_BYTES = 2 * 1024 * 1024;
const ATTACHMENT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const MIME_TYPE_PATTERN =
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u;
const ATTACHMENT_KINDS = new Set(["audio", "document", "image", "video"]);

export type AttachmentReadErrorCode =
  | "invalid_request"
  | "not_found"
  | "invalid_metadata"
  | "integrity_failed";

export class AttachmentReadError extends Error {
  constructor(
    readonly code: AttachmentReadErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AttachmentReadError";
  }
}

function fail(
  code: AttachmentReadErrorCode,
  id: string | undefined,
  reason: string,
): never {
  const label = id ? `Attachment ${id}` : "Attachment read";
  throw new AttachmentReadError(code, `${label} ${reason}.`);
}

function parseDescriptor(
  raw: string,
  requestedId: string,
): { descriptor: ManagedAttachmentDescriptor; storedName: string } {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    fail("invalid_metadata", requestedId, "has invalid metadata");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_metadata", requestedId, "has invalid metadata");
  }
  const metadata = value as Record<string, unknown>;
  const { id, name, kind, mimeType, sizeBytes, sha256, storedName } = metadata;
  if (
    metadata.version !== 1 ||
    id !== requestedId ||
    typeof name !== "string" ||
    name.length === 0 ||
    name.length > MAX_ATTACHMENT_NAME_LENGTH ||
    basename(name) !== name ||
    hasFilenameControlCharacters(name) ||
    typeof kind !== "string" ||
    !ATTACHMENT_KINDS.has(kind) ||
    typeof mimeType !== "string" ||
    mimeType.length === 0 ||
    mimeType.length > MAX_MIME_TYPE_LENGTH ||
    !MIME_TYPE_PATTERN.test(mimeType) ||
    typeof sizeBytes !== "number" ||
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes < 0 ||
    sizeBytes > MAX_ATTACHMENT_BYTES ||
    typeof sha256 !== "string" ||
    !SHA256_PATTERN.test(sha256) ||
    typeof storedName !== "string" ||
    basename(storedName) !== storedName ||
    !storedName.startsWith(`${requestedId}.`) ||
    !new RegExp(`^${requestedId}\\.[a-z0-9]{1,10}$`, "u").test(storedName)
  ) {
    fail("invalid_metadata", requestedId, "has invalid metadata");
  }
  return {
    descriptor: {
      id: requestedId,
      name,
      kind: kind as ManagedAttachmentDescriptor["kind"],
      mimeType,
      sizeBytes,
      sha256,
    },
    storedName,
  };
}

async function canonicalContainedFile(
  attachmentsRoot: string,
  candidatePath: string,
  id: string,
): Promise<string> {
  try {
    const canonicalPath = await realpath(candidatePath);
    if (dirname(canonicalPath) !== attachmentsRoot) {
      fail("invalid_metadata", id, "has unsafe storage");
    }
    const fileStat = await stat(canonicalPath);
    if (!fileStat.isFile()) fail("invalid_metadata", id, "has invalid storage");
    return canonicalPath;
  } catch (error) {
    if (error instanceof AttachmentReadError) throw error;
    fail("not_found", id, "is unavailable");
  }
}

/**
 * Reads one managed attachment's verified bytes for the desktop preview
 * bridge. This is the read half of the sidecar format `attachment-import`
 * writes: the payload is returned only after strict metadata, containment,
 * size, and SHA-256 verification, and the renderer never sees a file path.
 */
export async function readManagedAttachment(
  runtimeDataDir: string,
  attachmentId: string,
): Promise<{ descriptor: ManagedAttachmentDescriptor; bytes: Buffer }> {
  if (
    attachmentId !== attachmentId.toLowerCase() ||
    !ATTACHMENT_ID_PATTERN.test(attachmentId)
  ) {
    fail("invalid_request", undefined, "contains an invalid attachment ID");
  }
  const dataRoot = await realpath(resolve(runtimeDataDir)).catch(() => {
    fail("invalid_request", undefined, "storage is unavailable");
  });
  const attachmentsRoot = await realpath(join(dataRoot, "attachments")).catch(
    () => fail("not_found", attachmentId, "is unavailable"),
  );
  if (dirname(attachmentsRoot) !== dataRoot) {
    fail("invalid_request", undefined, "storage is unavailable");
  }

  const sidecarPath = await canonicalContainedFile(
    attachmentsRoot,
    join(attachmentsRoot, `${attachmentId}.meta.json`),
    attachmentId,
  );
  let sidecar: { descriptor: ManagedAttachmentDescriptor; storedName: string };
  try {
    const bytes = await readRegularFile(sidecarPath, MAX_SIDECAR_BYTES);
    sidecar = parseDescriptor(bytes.toString("utf8"), attachmentId);
  } catch (error) {
    if (error instanceof AttachmentReadError) throw error;
    fail("invalid_metadata", attachmentId, "has invalid metadata");
  }

  const dataPath = await canonicalContainedFile(
    attachmentsRoot,
    join(attachmentsRoot, sidecar.storedName),
    attachmentId,
  );
  try {
    const bytes = await readRegularFile(dataPath, sidecar.descriptor.sizeBytes);
    if (bytes.byteLength !== sidecar.descriptor.sizeBytes) {
      fail("integrity_failed", attachmentId, "failed integrity validation");
    }
    const digest =
      bytes.byteLength < ASYNC_HASH_BYTES
        ? createHash("sha256").update(bytes).digest("hex")
        : Buffer.from(await subtle.digest("SHA-256", bytes)).toString("hex");
    if (digest !== sidecar.descriptor.sha256) {
      fail("integrity_failed", attachmentId, "failed integrity validation");
    }
    return { descriptor: sidecar.descriptor, bytes };
  } catch (error) {
    if (error instanceof AttachmentReadError) throw error;
    fail("integrity_failed", attachmentId, "failed integrity validation");
  }
}
