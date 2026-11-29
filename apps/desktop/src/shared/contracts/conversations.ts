import type { ManagedAttachmentDescriptor } from "./desktop";

export interface SessionSummary {
  botId?: string;
  sessionId: string;
  conversationKind?: "group";
  readOnly?: boolean;
  projectId?: string;
  workspacePath?: string;
  projectContext?: SessionProjectContext;
  title?: string;
  continuityKey?: string;
  parentSessionId?: string;
  forkedFromMessageId?: string;
  rootSessionId?: string;
  messageCount: number;
  startedAt?: string;
  endedAt?: string;
  participants: Array<"user" | "assistant" | "system">;
  preview: string[];
}

export interface SessionProjectContext {
  name: string;
  description?: string;
  instructions?: string;
}

/** Native host is the authority for each immutable conversation scope. */
export interface BotConversationScope {
  sessionId: string;
  botId: string;
  projectId?: string;
  workspacePath: string;
  projectContext?: SessionProjectContext;
  createdAt: string;
  updatedAt: string;
}

export interface BotConversationScopeResponse {
  conversation: BotConversationScope;
}

export interface SessionsResponse {
  sessions: SessionSummary[];
  hasMore?: boolean;
}

export interface StoredMessage {
  botId?: string;
  id: string;
  originMessageId?: string;
  sessionId: string;
  roomId: string;
  entityId: string;
  role: "user" | "assistant" | "system";
  text: string;
  attachments?: ManagedAttachmentDescriptor[];
  createdAt: string;
}

export interface SessionMessagesResponse {
  messages: StoredMessage[];
  hasEarlier?: boolean;
  nextOffset?: number;
  totalMessages?: number;
}

export interface SessionForkRequest {
  botId?: string;
  sourceSessionId: string;
  throughMessageId?: string;
  beforeMessageId?: string;
}

export interface SessionForkResult {
  sessionId: string;
  sourceSessionId: string;
  parentSessionId: string;
  forkedFromMessageId: string;
  rootSessionId: string;
  boundaryMode: "before" | "full" | "through";
  copiedThroughMessageId?: string;
  continuityKey: string;
  copiedMessageCount: number;
  projectId?: string;
  summary: SessionSummary;
}

export interface SessionForkResponse {
  fork: SessionForkResult;
}

export type ActivityEventKind =
  | "chat-run"
  | "automation"
  | "delegation"
  | "approval"
  | "delivery"
  | "terminal"
  | "repository-change"
  | "codegen"
  | "log";

export type ActivityEventStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "skipped"
  | "approved"
  | "denied"
  | "expired"
  | "used"
  | "delivered"
  | "recorded";

export type ActivityEventTarget =
  | "chat"
  | "review"
  | "automations"
  | "orchestration"
  | "terminal"
  | "workspace"
  | "codegen"
  | "operations";

export interface ActivityEvent {
  botId?: string;
  id: string;
  kind: ActivityEventKind;
  sourceId: string;
  sessionId?: string;
  status: ActivityEventStatus;
  occurredAt: string;
  title: string;
  safeSummary: string;
  target: ActivityEventTarget;
}

export interface ActivityFeedResponse {
  events: ActivityEvent[];
  cursor: string | null;
  updatedAt: string | null;
}

export interface ActivityExportResponse {
  schemaVersion: 1;
  generatedAt: string;
  redaction: "summary-only";
  byteLimit: number;
  byteLength: number;
  truncated: boolean;
  events: Array<Omit<ActivityEvent, "id" | "sourceId" | "sessionId">>;
}

export interface SessionSearchHit {
  botId?: string;
  sessionId: string;
  projectId?: string;
  createdAt: string;
  role: "user" | "assistant" | "system";
  text: string;
}

export interface SessionSearchResponse {
  hits: SessionSearchHit[];
}

export interface SessionUsageSummary {
  sessionId: string;
  title?: string;
  continuityKey?: string;
  messageCount: number;
  userMessages: number;
  assistantMessages: number;
  systemMessages: number;
  startedAt?: string;
  endedAt?: string;
  characterCount: number;
  estimatedTokens: number;
  context?: {
    estimatedTokens: number;
    contextWindowTokens: number;
    usageFraction: number;
    percent: number;
    overThreshold: boolean;
    estimated: true;
    sampledMessages: number;
    totalMessages: number;
    truncated: boolean;
    provider: string;
    model: string;
  };
  lastPreview?: string;
}

export interface SessionTitleRequest {
  sessionId: string;
  title: string;
}
