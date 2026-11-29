export type DesktopCommand =
  | "new-chat"
  | "command-palette"
  | "settings"
  | "toggle-sidebar"
  | "toggle-terminal"
  | "toggle-inspector";
export interface FileSelection {
  canceled: boolean;
  paths: string[];
}
export interface ProjectResourceSelection extends FileSelection {
  kind: "file" | "folder";
}
export type ManagedAttachmentKind = "audio" | "document" | "image" | "video";
export interface ManagedAttachmentDescriptor {
  botId?: string;
  id: string;
  name: string;
  kind: ManagedAttachmentKind;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}
export interface AttachmentSelection {
  canceled: boolean;
  attachments: ManagedAttachmentDescriptor[];
  /** Opaque main-process lease for uncommitted standard attachment cleanup. */
  cleanupCapability?: string;
}
export interface ChatAttachmentImportFile {
  name: string;
  bytes: Uint8Array;
}
export interface ChatAttachmentImportRequest {
  botId?: string;
  files: ChatAttachmentImportFile[];
}
export interface AttachmentCleanupRequest {
  botId?: string;
  attachmentIds: string[];
  cleanupCapability: string;
}
export interface AttachmentContentRequest {
  botId?: string;
  attachmentId: string;
}
/**
 * Verified managed-attachment bytes read through the privileged desktop bridge.
 * The main process re-validates sidecar containment, size, and SHA-256 before
 * anything reaches the renderer; the renderer must still render by declared
 * MIME/kind rather than sniffing active content.
 */
export interface ManagedAttachmentContent {
  descriptor: ManagedAttachmentDescriptor;
  bytes: Uint8Array;
}
export type SupportedRecordedAudioMime =
  | "audio/mp4"
  | "audio/mpeg"
  | "audio/ogg"
  | "audio/wav"
  | "audio/webm";
export interface RecordedAudioImportRequest {
  botId?: string;
  bytes: Uint8Array;
  mimeType: SupportedRecordedAudioMime;
  name: string;
}
export interface WorkspaceState {
  currentPath: string;
  recentPaths: string[];
}
export interface DesktopLifecycleState {
  keepRunningInBackground: boolean;
}
export type DesktopUpdatePhase =
  | "unavailable"
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "current"
  | "error";
export interface DesktopUpdateState {
  phase: DesktopUpdatePhase;
  message: string;
  version?: string;
  progress?: number;
}
export interface WorkspacePickResult {
  canceled: boolean;
  state: WorkspaceState;
}
export interface DesktopCommandRequest {
  command: string;
  timeoutMs?: number;
}
export type DesktopCommandResult =
  | { status: "cancelled" }
  | { status: "completed"; result: unknown };
