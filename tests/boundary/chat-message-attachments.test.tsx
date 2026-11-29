// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MessageAttachmentList } from "../../apps/desktop/src/renderer/chat/MessageAttachmentList";
import type { ManagedAttachmentDescriptor } from "../../apps/desktop/src/shared/contracts";

const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
const previousBridge = Object.getOwnPropertyDescriptor(window, "doolittle");
const previousCreateObjectUrl = URL.createObjectURL;
const previousRevokeObjectUrl = URL.revokeObjectURL;

const bridge = {
  readChatAttachment: vi.fn(),
};
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let objectUrls: string[];

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  objectUrls = [];
  vi.resetAllMocks();
  Object.defineProperty(window, "doolittle", {
    configurable: true,
    value: bridge,
  });
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:mock-${objectUrls.length}`;
    objectUrls.push(url);
    return url;
  }) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  if (previousBridge)
    Object.defineProperty(window, "doolittle", previousBridge);
  else Reflect.deleteProperty(window, "doolittle");
  URL.createObjectURL = previousCreateObjectUrl;
  URL.revokeObjectURL = previousRevokeObjectUrl;
});

function attachment(
  overrides: Partial<ManagedAttachmentDescriptor> = {},
): ManagedAttachmentDescriptor {
  return {
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a01",
    name: "notes.txt",
    kind: "document",
    mimeType: "text/plain",
    sizeBytes: 5,
    sha256: "a".repeat(64),
    ...overrides,
  };
}

function contentResponse(
  descriptor: ManagedAttachmentDescriptor,
  bytes: Uint8Array,
) {
  return { descriptor, bytes };
}

async function render(
  attachments: ManagedAttachmentDescriptor[],
  botId?: string,
) {
  await act(async () => {
    root.render(
      <MessageAttachmentList attachments={attachments} botId={botId} />,
    );
  });
  // Allow the asynchronous content read to settle.
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });
}

it("renders an image preview from verified attachment bytes", async () => {
  const image = attachment({
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a02",
    name: "photo.png",
    kind: "image",
    mimeType: "image/png",
  });
  const bytes = new Uint8Array([1, 2, 3, 4, 5]);
  bridge.readChatAttachment.mockResolvedValue(contentResponse(image, bytes));
  await render([image], "bot-a");
  expect(bridge.readChatAttachment).toHaveBeenCalledWith({
    attachmentId: image.id,
    botId: "bot-a",
  });
  const img = host.querySelector("img.chat-attachment-image");
  expect(img).not.toBeNull();
  expect(img?.getAttribute("src")).toMatch(/^blob:mock-/u);
  expect(host.textContent).toContain("photo.png");
});

it("shows an honest unavailable state when the image read fails", async () => {
  const image = attachment({
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a03",
    name: "missing.png",
    kind: "image",
    mimeType: "image/png",
  });
  bridge.readChatAttachment.mockRejectedValue(new Error("not found"));
  await render([image]);
  expect(host.querySelector("img")).toBeNull();
  expect(host.textContent).toContain("Preview is unavailable");
  // The honest chip metadata remains available.
  expect(host.textContent).toContain("missing.png");
});

it("rejects previews whose descriptor does not match the message", async () => {
  const image = attachment({
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a04",
    name: "swapped.png",
    kind: "image",
    mimeType: "image/png",
  });
  const mismatched = { ...image, sha256: "b".repeat(64) };
  bridge.readChatAttachment.mockResolvedValue(
    contentResponse(mismatched, new Uint8Array([1, 2, 3, 4, 5])),
  );
  await render([image]);
  expect(host.querySelector("img")).toBeNull();
  expect(host.textContent).toContain("Preview is unavailable");
});

it("renders native audio controls for audio attachments", async () => {
  const audio = attachment({
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a05",
    name: "voice.mp3",
    kind: "audio",
    mimeType: "audio/mpeg",
  });
  bridge.readChatAttachment.mockResolvedValue(
    contentResponse(audio, new Uint8Array([1, 2, 3, 4, 5])),
  );
  await render([audio]);
  const element = host.querySelector("audio.chat-attachment-audio");
  expect(element).not.toBeNull();
  expect(element?.hasAttribute("controls")).toBe(true);
});

it("loads document text only on explicit disclosure", async () => {
  const document_ = attachment({
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a06",
    name: "notes.md",
    kind: "document",
    mimeType: "text/markdown",
  });
  const bytes = new TextEncoder().encode("hello attachment text");
  bridge.readChatAttachment.mockResolvedValue(
    contentResponse(
      { ...document_, sizeBytes: bytes.byteLength },
      new Uint8Array(bytes),
    ),
  );
  await render([{ ...document_, sizeBytes: bytes.byteLength }]);
  expect(bridge.readChatAttachment).not.toHaveBeenCalled();
  const toggle = host.querySelector<HTMLButtonElement>(
    ".chat-attachment-text-toggle",
  );
  expect(toggle).not.toBeNull();
  await act(async () => {
    toggle?.click();
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(bridge.readChatAttachment).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("hello attachment text");
});

it("offers no fake preview affordance for binary documents", async () => {
  const pdf = attachment({
    id: "4c0d1a2e-6f0e-4a1e-8a6d-9f3c9c0f1a07",
    name: "spec.pdf",
    kind: "document",
    mimeType: "application/pdf",
  });
  await render([pdf]);
  expect(host.querySelector(".chat-attachment-text-toggle")).toBeNull();
  expect(bridge.readChatAttachment).not.toHaveBeenCalled();
  expect(host.textContent).toContain("spec.pdf");
});
