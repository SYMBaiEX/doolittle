import type { DesktopUiInterfaceBridge } from "../ui-interface";
import type { BackendState } from "./backend";
import type {
  AttachmentCleanupRequest,
  AttachmentContentRequest,
  AttachmentSelection,
  ChatAttachmentImportRequest,
  DesktopCommand,
  DesktopCommandRequest,
  DesktopCommandResult,
  DesktopLifecycleState,
  DesktopUpdateState,
  FileSelection,
  ManagedAttachmentContent,
  ManagedAttachmentDescriptor,
  ProjectResourceSelection,
  RecordedAudioImportRequest,
  WorkspacePickResult,
  WorkspaceState,
} from "./desktop";
import type {
  EditorProjectContextRequest,
  EditorProjectContextResult,
  EditorProjectRevisionRequest,
  WorkspaceFileSaveRequest,
  WorkspaceFileSaveResult,
} from "./editor";
import type {
  RepositoryMutationDesktopResult,
  RepositoryMutationRequest,
  RepositoryWorktreeCreateRequest,
  RepositoryWorktreeCreateResult,
} from "./repository";
import type {
  ProviderAuthProvider,
  ProviderAuthStartOptions,
  ProviderAuthState,
} from "./runtime";
import type {
  InteractiveTerminalInputRequest,
  InteractiveTerminalOutputResult,
  InteractiveTerminalResizeRequest,
  InteractiveTerminalSession,
  InteractiveTerminalStartRequest,
  InteractiveTerminalStartResult,
  TerminalStreamEvent,
  TerminalStreamRequest,
} from "./terminal";
import type {
  AgentTransportRequest,
  AgentTransportResponse,
  ChatEvent,
  ChatRequest,
  ChatRunSubscription,
} from "./transport";

export interface DoolittleDesktopBridge {
  platform: "darwin" | "win32" | "linux";
  ui?: DesktopUiInterfaceBridge;
  getBackendState(): Promise<BackendState>;
  retryBackend(): Promise<BackendState>;
  onBackendState(listener: (state: BackendState) => void): () => void;
  getWorkspaceState(): Promise<WorkspaceState>;
  pickWorkspace(): Promise<WorkspacePickResult>;
  openWorkspace(path: string): Promise<WorkspacePickResult>;
  switchWorkspace(path: string): Promise<WorkspacePickResult>;
  onWorkspaceState(listener: (state: WorkspaceState) => void): () => void;
  onAppCommand(listener: (command: DesktopCommand) => void): () => void;
  getLifecycleState(): Promise<DesktopLifecycleState>;
  setKeepRunningInBackground(enabled: boolean): Promise<DesktopLifecycleState>;
  getUpdateState(): Promise<DesktopUpdateState>;
  checkForUpdates(): Promise<DesktopUpdateState>;
  downloadUpdate(): Promise<DesktopUpdateState>;
  installUpdate(): Promise<void>;
  onUpdateState(listener: (state: DesktopUpdateState) => void): () => void;
  pickFiles(): Promise<FileSelection>;
  pickProjectFiles(): Promise<ProjectResourceSelection>;
  pickProjectFolders(purpose?: "chat"): Promise<ProjectResourceSelection>;
  pickChatAttachments(botId?: string): Promise<AttachmentSelection>;
  importChatAttachments(
    request: ChatAttachmentImportRequest,
  ): Promise<AttachmentSelection>;
  discardChatAttachments(request: AttachmentCleanupRequest): Promise<void>;
  commitChatAttachments(request: AttachmentCleanupRequest): Promise<void>;
  readChatAttachment(
    request: AttachmentContentRequest,
  ): Promise<ManagedAttachmentContent>;
  importRecordedAudio(
    request: RecordedAudioImportRequest,
  ): Promise<ManagedAttachmentDescriptor>;
  discardRecordedAudio(recordingId: string, botId?: string): Promise<void>;
  startProviderAuth(
    provider: ProviderAuthProvider,
    options?: ProviderAuthStartOptions,
  ): Promise<ProviderAuthState>;
  getProviderAuthState(
    provider: ProviderAuthProvider,
  ): Promise<ProviderAuthState>;
  submitProviderAuthCode(
    provider: ProviderAuthProvider,
  ): Promise<ProviderAuthState>;
  cancelProviderAuth(
    provider: ProviderAuthProvider,
  ): Promise<ProviderAuthState>;
  acknowledgeProviderAuth(
    provider: ProviderAuthProvider,
  ): Promise<ProviderAuthState>;
  requestAgent(request: AgentTransportRequest): Promise<AgentTransportResponse>;
  cancelAgentRequest(requestId: string, botId?: string): Promise<void>;
  runCommand(request: DesktopCommandRequest): Promise<DesktopCommandResult>;
  startTerminalRun(request: TerminalStreamRequest): Promise<void>;
  cancelTerminalRun(requestId: string): Promise<void>;
  onTerminalEvent(listener: (event: TerminalStreamEvent) => void): () => void;
  startInteractiveTerminal(
    request: InteractiveTerminalStartRequest,
  ): Promise<InteractiveTerminalStartResult>;
  writeInteractiveTerminal(
    request: InteractiveTerminalInputRequest,
  ): Promise<InteractiveTerminalSession>;
  resizeInteractiveTerminal(
    request: InteractiveTerminalResizeRequest,
  ): Promise<InteractiveTerminalSession>;
  interruptInteractiveTerminal(
    sessionId: string,
    botId?: string,
  ): Promise<InteractiveTerminalSession>;
  closeInteractiveTerminal(
    sessionId: string,
    botId?: string,
  ): Promise<InteractiveTerminalSession>;
  getInteractiveTerminalOutput(
    sessionId: string,
    cursor: number,
    botId?: string,
  ): Promise<InteractiveTerminalOutputResult>;
  getEditorProjectContext(
    request: EditorProjectContextRequest,
  ): Promise<EditorProjectContextResult>;
  getEditorProjectRevision(
    request: EditorProjectRevisionRequest,
  ): Promise<string>;
  saveWorkspaceFile(
    request: WorkspaceFileSaveRequest,
  ): Promise<WorkspaceFileSaveResult>;
  createWorktree(
    request: RepositoryWorktreeCreateRequest,
  ): Promise<RepositoryWorktreeCreateResult>;
  mutateRepository(
    request: RepositoryMutationRequest,
  ): Promise<RepositoryMutationDesktopResult>;
  startChat(request: ChatRequest): Promise<void>;
  subscribeChat(request: ChatRunSubscription): Promise<void>;
  cancelChat(requestId: string, botId?: string): Promise<void>;
  onChatEvent(listener: (event: ChatEvent) => void): () => void;
}
