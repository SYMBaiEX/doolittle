import type {
  ChatContextMessageCapsule,
  ChatPresentationMessage as SharedChatPresentationMessage,
  ChatPresentationPart as SharedChatPresentationPart,
  RunReceipt as SharedRunReceipt,
  RunReceiptStore as SharedRunReceiptStore,
} from "@doolittle/chat-presentation/models";
import {
  attachmentSize,
  fileName,
  isRunUpdateEvent,
  retainRunEvents,
  runActionLabel,
  runEventKey,
  historicalRunReceipt as sharedHistoricalRunReceipt,
} from "@doolittle/chat-presentation/models";
import type {
  DesktopRunUpdate,
  ManagedAttachmentDescriptor,
} from "../../shared/contracts";
import type { MemoryMatchSnapshot, SavedProfileMatch } from "../memory-matches";

/** Both slash and historical bang commands route through the runtime catalog. */
export function isCommandMessage(message: string): boolean {
  return message.startsWith("/") || message.startsWith("!");
}

export type {
  ChatContextMessageCapsule,
  Role,
} from "@doolittle/chat-presentation/models";
export type CopyState = "copied" | "failed";
export type BranchMode = "edit" | "fork" | "retry";

export const MAX_MESSAGE_ATTACHMENTS = 8;
export const MAX_MESSAGE_ATTACHMENT_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_MESSAGE_ATTACHMENT_BYTES = 50 * 1024 * 1024;

export interface ChatMemoryMatchState {
  query: string;
  matches: SavedProfileMatch[];
  status: "idle" | "loading" | "ready" | "error";
}

export interface DisplayMessage {
  id: string;
  /** Durable turn identity retained when optimistic IDs become history IDs. */
  runId?: string;
  role: "user" | "assistant";
  content: string;
  attachments?: ManagedAttachmentDescriptor[];
  createdAt: string;
  pending?: boolean;
  error?: boolean;
  replayGap?: true;
  memoryMatch?: MemoryMatchSnapshot;
  contextCapsule?: ChatContextMessageCapsule;
}

export type ConversationStore = Record<string, DisplayMessage[]>;

export type {
  ArtifactReference,
  ChatPresentationStatus,
  SourceReference,
  ToolInvocation,
  ToolInvocationOutputBlock,
  ToolInvocationStatus,
} from "@doolittle/chat-presentation/models";

/** Desktop attachments retain their managed descriptor shape in presentation parts. */
export type AttachmentReference = ManagedAttachmentDescriptor;
export type ChatPresentationPart =
  SharedChatPresentationPart<ManagedAttachmentDescriptor>;
export type ChatPresentationMessage =
  SharedChatPresentationMessage<ManagedAttachmentDescriptor>;

/** Desktop routing metadata specializes, but does not alter, the contracts receipt. */
export type RunReceipt = SharedRunReceipt<DesktopRunUpdate>;
export type RunReceiptStore = SharedRunReceiptStore<DesktopRunUpdate>;

export const RUN_RECEIPTS_STATE_KEY = "run.receipts";

export {
  attachmentSize,
  fileName,
  retainRunEvents,
  runActionLabel,
  runEventKey,
};

export function isDesktopRunUpdate(value: unknown): value is DesktopRunUpdate {
  return isRunUpdateEvent(value);
}

/**
 * Rebuild a desktop receipt from persisted runtime evidence. The shared
 * admission validates the contracts envelope; desktop routing fields remain
 * optional runtime metadata on the preserved objects.
 */
export function historicalRunReceipt(
  run: unknown,
  persistedUpdates: unknown,
): RunReceipt | null {
  return sharedHistoricalRunReceipt(run, persistedUpdates) as RunReceipt | null;
}
