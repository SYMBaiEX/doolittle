import type {
  ChatPresentationPart,
  SourceReference,
} from "@doolittle/chat-presentation";
import type { CliTone } from "../activity-chrome";

export interface ResponseTranscriptEntry {
  label: string;
  body: string;
  at: string;
  elapsed?: string;
  kind?: "user" | "assistant" | "shell" | "command" | "system";
  tone?: CliTone;
  status?: "completed" | "failed" | "cancelled";
  pending?: boolean;
  /** Runtime-owned turn identity when the entry is backed by an agent run. */
  runId?: string;
  /** Additive structured evidence projection; `body` remains the fallback. */
  parts?: ChatPresentationPart[];
  /** Structured public sources referenced by invocation evidence. */
  sources?: SourceReference[];
  /** Chronological tool/run activity owned by this turn. Renderers may fold
   * it for a viewport, but the durable entry retains every observed line. */
  toolTrace?: string[];
}
