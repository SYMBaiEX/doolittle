# Chat system redesign foundation

Round 33 audit, research synthesis, architecture, and implementation plan for the multi-round chat redesign. This document is intentionally a foundation, not a commitment to implement every item in one round.

## Product interpretation

The user asked for “a complete redesign of the chat system so it can render all formats but we also include all tools to have a proper ai chat application, right now it feels very raw overall and not enriched by design.”

The audit shows that Doolittle is not starting from a raw text-only transcript. It already has a streaming-aware Markdown pipeline, custom code chrome, run receipts, tool disclosure, attachments, voice dictation, queueing, steering, branching, approval and input-request surfaces. The raw feeling comes from four structural gaps:

1. **Everything important is still projected through one plain string.** Text, legacy embedded tool JSON, errors, partial output, and final output all share `DisplayMessage.content`; there are no first-class parts for reasoning, citations, tool invocations, artifacts, or structured results.
2. **The best rendering is scattered across overlapping surfaces.** `ToolActivityGroup`, `RunReceiptView`, codegen `ArtifactViewer`, and message Markdown each solve a slice independently rather than feeding one format/activity render registry.
3. **High-value formats are absent or only generic.** Math and Mermaid render as plain text/code because the optional Streamdown plugins are not installed; attachments are chips without previews; artifacts are visible in orchestration but not in chat; citations are buried inside a tool details disclosure.
4. **The application polish is present but quiet to the point of being hard to discover.** Message actions are mostly in an overflow/context menu, evidence is collapsed behind generic “Tool activity” rows, sources are not claim-anchored, and there is no coherent visual language for “answer, evidence, action, artifact.”

The redesign should therefore be an **enrichment and unification**, not a rewrite. Preserve the strong runtime/transport invariants and the restrained messenger design, while introducing a structured presentation model and a coherent renderer registry.

## Scope boundary

Rounds 34-36 are **desktop-chat-led**. The terminal client has a deliberately different rendering medium: its durable transcript entry is a label/body/status object plus line-oriented `toolTrace` strings (`apps/cli/src/cli/transcript-renderer/types.ts:3-14`), the live response builder only carries that textual trail (`apps/cli/src/cli/tui-transcript/live-response.ts:9-33`), and the terminal renderer folds the latest few trace lines for viewport/export behavior (`apps/cli/src/cli/transcript-renderer/shared.ts:235-282`). Rich visual artifacts, hover citations, Mermaid, KaTeX, canvas panels, and desktop pointer/touch interactions do not translate directly to that surface.

The shared contract work must therefore remain transport-compatible and additive so CLI clients can ignore unknown parts. Desktop owns the format registry and enrichment UX in rounds 34-36. CLI should adopt only the normalized facts that fit its medium, such as clearer textual activity traces or exported source lists, in a separate follow-up rather than becoming a blocking dependency for the desktop redesign.

## Current-state inventory

### Transport and data projection

- `ChatPage` sends one string plus attachment IDs. The visible user message is plain text; hidden context is composed into the outbound string before dispatch (`apps/desktop/src/renderer/ChatPage.tsx:888-919`, `1103-1114`).
- Optimistic history is a pair of `DisplayMessage` records: user content and an empty pending assistant string (`apps/desktop/src/renderer/ChatPage.tsx:1056-1088`).
- Live output is append-only text. `response.output_text.delta` batches into `message.content` on an animation frame (`apps/desktop/src/renderer/chat/useChatRunLifecycle.ts:562-575`); completion replaces the accumulated string with the terminal response (`apps/desktop/src/renderer/chat/useChatRunLifecycle.ts:602-608`).
- The server emits those deltas with a fixed `part_id: "assistant-text"` (`packages/agent/src/server/routes/conversation/chat.ts:478-505`) and emits run events separately as `agent.run` (`packages/agent/src/server/routes/conversation/chat.ts:506-512`). Terminal completion carries only `response`, character, and a run summary (`packages/agent/src/server/routes/conversation/chat.ts:566-575`).
- Durable history is plain `StoredMessage.text` plus optional attachment descriptors; there is no parts/metadata/citation/artifact field (`packages/agent/src/types/session.ts:10-20`). The desktop history adapter maps that directly into `DisplayMessage.content` (`apps/desktop/src/renderer/chat/useChatConversationState.ts:99-116`).
- `DisplayMessage` itself has role, content, attachments, createdAt, pending/error/replayGap, memory-match, and context-capsule fields only (`apps/desktop/src/renderer/chat/models.ts:35-48`).
- Structured run evidence does exist, but in parallel rather than in the message: `RunToolActivity` can carry action, origin, phase, title/kind, command and redacted command detail, directory, paths, summary, output, exit code, and duration (`packages/contracts/src/run.ts:195-212`). `RunSnapshot` carries lifecycle status, active/last action, mutations, degradation, timing, wallet activities, and error state (`packages/contracts/src/run.ts:101-126`).

**Implication:** the redesign cannot be purely renderer-side if we want citations, reasoning, artifacts, or typed tool results as first-class content. It needs an additive projection contract. Until that exists, the renderer can normalize current data into parts but must not invent evidence.

### Markdown and prose rendering

`MessageMarkdown` is the single prose pipeline for assistant text and approved prose tool output (`apps/desktop/src/renderer/components/message-markdown.tsx:11-16`). It currently:

- uses Streamdown 2.8.0 in streaming/static mode with unterminated-Markdown repair, `dir="auto"`, link safety, HTML indentation normalization, and a circle caret (`apps/desktop/src/renderer/components/message-markdown.tsx:64-89`);
- sanitizes links and allows only fragment/HTTP(S)/mailto links; images are further restricted to explicit HTTP(S) (`apps/desktop/src/renderer/components/message-markdown.tsx:17-22`, `24-52`);
- replaces fenced code and images with custom components (`apps/desktop/src/renderer/components/message-markdown.tsx:54-57`);
- disables Streamdown's built-in code controls and enables table copy but not table download/fullscreen (`apps/desktop/src/renderer/components/message-markdown.tsx:58-61`);
- sets `animated={false}` even while streaming (`apps/desktop/src/renderer/components/message-markdown.tsx:74-83`).

The installed Streamdown core includes `remark-gfm` plus raw/sanitize/harden rehype plugins. A local static-render probe against the installed package confirmed tables, task lists, strikethrough, autolinks, and footnotes render. It also confirmed that `$…$`/`$$…$$` math remains literal and a `mermaid` fence remains a code block because `@streamdown/math`, `@streamdown/mermaid`, `@streamdown/code`, and `@streamdown/cjk` are not installed.

Precise coverage today:

| Format                           | Current behavior                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| CommonMark prose                 | Headings, paragraphs, emphasis, lists, blockquotes, rules, links, inline code, fenced code                                      |
| GFM tables                       | Rendered; copy control enabled; custom table styling in `message-content.css`                                                   |
| Task lists                       | Rendered as disabled checkboxes through GFM                                                                                     |
| Strikethrough/autolinks          | Rendered through GFM; links pass safety transform/modal behavior                                                                |
| Footnotes                        | Rendered by the installed pipeline, but not deliberately styled as a citation system                                            |
| Inline math / display math       | Not rendered; literal text because the math plugin is absent                                                                    |
| Mermaid/diagrams                 | Not rendered as diagrams; generic fenced code because the Mermaid plugin is absent                                              |
| CJK emphasis/autolink edge cases | Core GFM only; optional CJK plugin absent                                                                                       |
| Raw HTML                         | Sanitized/hardened HTML can render, but only a small set has deliberate chat styling                                            |
| Images in Markdown               | Remote HTTP(S) only, lazy loaded, no-referrer, fallback text; no viewer/download chrome (`message-markdown.tsx:24-52`)          |
| User hard line breaks            | User paragraphs/list items use `white-space: pre-wrap` (`chat-transcript.css:96-98`); assistant text follows Markdown semantics |

### Code blocks and diffs

The custom code block is already one of the strongest surfaces:

- language aliases/labels, filename and `startLine` metastring parsing (`apps/desktop/src/renderer/components/MessageCodeBlock.tsx:20-115`);
- lazy Shiki highlighting for bash, css, go, html, javascript, json, jsx, python, rust, sql, tsx, typescript, yaml (`apps/desktop/src/renderer/components/message-code-highlight.ts:5-22`, `69-99`);
- deferred highlighting while a fence is incomplete, over 24k characters, or contains very long lines (`MessageCodeBlock.tsx:160-183`);
- language/filename header, diff addition/deletion counts, streaming badge, expand, wrap, copy, line numbers, keyboard-scrollable region (`MessageCodeBlock.tsx:190-297`);
- diff line coloring both in message code blocks and tool payload consoles (`message-content.css:398-411`, `chat-activity.css:330-342`).

Missing relative to the reference class: no download, no file/apply action, no runtime action, no diagram/math rendering, no syntax support outside the small grammar set, no structured multi-file diff presentation, and no artifact/canvas handoff. Copy remains available while streaming; best-in-class streaming renderers usually avoid or clearly mark copying incomplete code.

### Message assembly and activity rendering

- `MessageContent` parses embedded legacy `tool_call`/`tool_result` JSON out of assistant text, renders prose through `MessageMarkdown`, then a collapsible `ToolActivityGroup`; if there is no text or activity it shows “Working…” or “No response text was returned.” (`apps/desktop/src/renderer/components/MessageContent.tsx:58-99`).
- `parseAgentMessage` preserves fenced examples while stripping real embedded event JSON and reconstructing legacy read/search results (`apps/desktop/src/renderer/components/message-output.ts:311-375`). This is important compatibility behavior, but it is a legacy adapter rather than a target architecture.
- `ChatMessage` removes duplicate failure boilerplate when a run receipt already explains the failure (`apps/desktop/src/renderer/chat/ChatMessage.tsx:34-80`), chooses message state (`streaming`, `waiting`, `error`, `stopped`, `complete`) at `ChatMessage.tsx:139-148`, and composes receipt, wallet cards, replay notices, content, attachments, context capsule, memory source, and actions at `ChatMessage.tsx:191-286`.
- If both legacy parsed tool activity and structured receipt activity exist, the embedded tools are suppressed in favor of the receipt (`ChatMessage.tsx:113-120`).

### Tool output rendering

Tool detail extraction is evidence-oriented and intentionally conservative:

- only `WEB_SEARCH`, `DOOLITTLE_RESEARCH`, `DOOLITTLE_CONSULT_BOT`, and `DOOLITTLE_SESSION_SEARCH` are allowed to render result text as Markdown (`apps/desktop/src/renderer/components/tool-activity-details.ts:12-33`);
- shell payloads recover command/exit/stdout/stderr/timeout from structured fields or legacy text (`tool-activity-details.ts:94-187`, `250-321`);
- unknown actions default to preformatted/raw payloads, with head/tail bounds and explicit truncation state (`tool-activity-details.ts:35-39`, `324-375`);
- `ToolActivityGroup` renders a collapsed aggregate, then per-tool rows, then payload sections with copy buttons, diff coloring, markdown only for the allowlist, full-result/input disclosures, and a sources section (`apps/desktop/src/renderer/components/ToolActivityGroup.tsx:39-116`, `118-257`, `260-418`).

Gaps:

- the top-level label is generic (“Tool activity”) even when the evidence contains a much richer sequence;
- input/output are mostly text or JSON payloads, not typed visual objects;
- web sources appear only inside expanded tool details (`ToolActivityGroup.tsx:118-137`), not as first-class citations attached to the answer;
- there are two overlapping activity models: embedded `ToolActivity` and runtime `RunToolActivity` receipts;
- no map from tool kind to product visualization beyond shell/diff/prose/search-source special cases.

### Run visualization, thinking, degraded states, approvals, and steering

- `runActivityItems` reconstructs a conservative evidence timeline from runtime events without inventing missing tool results (`apps/desktop/src/renderer/chat/run-activity.ts:97-245`).
- `runReceiptState` maps lifecycle facts to queued/planning/working/approval/complete/cancelled/failed/degraded labels (`run-activity.ts:253-290`); `liveRunActivity` projects current activity, elapsed time, quiet periods, and completion dwell (`run-activity.ts:418-497`).
- `RunReceiptView` renders a compact receipt row with expandable steps, timestamps/durations, command/output disclosure, changed files, “View changes,” errors, retry, degraded and stalled notices (`apps/desktop/src/renderer/chat/RunReceiptView.tsx:260-531`).
- There is **no reasoning-content stream**. `thinking` is only a run status mapped to “Planning”/“Thinking”; no reasoning tokens or plan document are present in the current contract.
- Approvals and structured input requests are composer-adjacent surfaces, polled every five seconds and rendered inline above the composer (`apps/desktop/src/renderer/chat/ChatComposer.tsx:271-298`, `644-663`). Approval cards expose command, reason, expiry, approve/deny and keyboard shortcuts (`apps/desktop/src/renderer/components/InlineApprovalPanel.tsx:189-300`); input cards support options, multi-select, Other, submit/dismiss (`apps/desktop/src/renderer/components/InlineInputRequestPanel.tsx:37-280`).
- Steering is deliberately narrow: plain text only, no attachments/capsules/commands; accepted steer input is inserted before the aggregate assistant response; rejections either retain the draft or queue it unchanged (`apps/desktop/src/renderer/chat/steer.ts:5-22`, `57-99`; `ChatPage.tsx:1419-1524`). The send control honestly labels this as “Steer or queue” because steerability is only known after backend acceptance (`apps/desktop/src/renderer/chat/send-control.ts:8-81`).

### Message actions and conversation management

Current actions are more capable than they appear:

- visible copy button plus overflow/context menu (`apps/desktop/src/renderer/chat/ChatTranscript.tsx:107-164`);
- copy, fork from this message, edit in a new branch for user messages, retry in a new branch for assistant messages, read aloud, save to project knowledge (`apps/desktop/src/renderer/chat/MessageActions.tsx:40-101`);
- branching is implemented as session forking rather than destructive edit/regeneration (`apps/desktop/src/renderer/ChatPage.tsx:1138-1189`);
- history pagination, scroll anchoring, jump-to-latest, unread counts, loading/error/empty states are in `ChatTranscript.tsx:178-509`;
- empty state uses project-aware prompt cards in `apps/desktop/src/renderer/chat/Welcome.tsx:25-170`.

Missing or weak compared with ChatGPT/Claude/Cursor-class UX: no visible regenerate/try-again affordance on a completed assistant turn outside overflow, no thumbs/feedback persistence, no share/export action, no variant carousel, no direct “edit in composer” interaction, no date separators or turn grouping, and actions are not consistently visible on touch/hover as a designed footer.

### Composer and attachments

The composer is already feature-rich:

- attach files, voice dictation, prompt library, skills/reusable completions, slash commands, model selector, project selector, context meter, queue/steer/send/stop (`apps/desktop/src/renderer/chat/ChatComposer.tsx:879-1271`);
- operational status, live activity detail, elapsed run time, pending approvals, queue status, attachments, context capsule, validation, memory/context details (`ChatComposer.tsx:532-878`);
- attachment constraints are 8 files/50 MB (`apps/desktop/src/renderer/chat/models.ts:26-27`).

Attachments in a sent message are only static chips with icon, kind, size, and copy-name/copy-details menu (`apps/desktop/src/renderer/chat/MessageAttachmentList.tsx:18-73`). The descriptor has id/name/kind/mimeType/size/hash but no URL, preview, extraction status, or content reference (`apps/desktop/src/shared/contracts/desktop.ts:15-24`). There is no paste/drag-drop path in the chat composer.

Separately, `ArtifactViewer` already knows how to lazily load and render codegen artifacts: PNG, audio, sandboxed HTML with a strict CSP, diff/markdown/json/text as preformatted content (`apps/desktop/src/renderer/components/ArtifactViewer.tsx:76-119`). It is currently used only by orchestration (`apps/desktop/src/renderer/orchestration/OrchestrationRunsPanel.tsx:588`), not chat.

### Visual system and interaction constraints

- Conversation width is `--chat-column: 820px` (`apps/desktop/src/renderer/chat/chat-surface.css:2`), with transcript rows constrained to that column (`chat-transcript.css:1-6`).
- Assistant messages are document-like full-width content; user messages are compact right-aligned bubbles (`chat-transcript.css:64-98`). This matches the reference-class pattern and should be preserved.
- Focus treatment is intentionally quiet: thin neutral outline, no glow or thick frame (`chat-transcript.css:157-161`; `docs/interface.md:23-27`).
- Design tokens already cover text scale, surfaces, borders, focus ring, terminal palette, light/dark themes, material variants, reduced motion/transparency, and forced colors. New work must use those tokens rather than Streamdown/shadcn defaults.
- `docs/interface.md` requires drafts/streams/request identities to survive presentation changes, honest runtime state, controlled context menus, reduced-motion and forced-color alternatives, and visual inspection for layout changes (`docs/interface.md:34-43`, `81-111`).

## Research synthesis

### Streaming Markdown and renderer landscape

Streamdown is the right base. It is purpose-built for tokenized AI output: remend heals incomplete emphasis/links/code fences, rendering is block-memoized so settled blocks do not reparse/reflow, copy controls can be suppressed while incomplete, and finished blocks remain stable. The configuration documentation confirms core GFM and security plugins, while math/CJK/Mermaid are optional plugins. Independent renderer comparisons reinforce the key point: `react-markdown` reparses entire documents and is a static baseline; parser-only libraries (`marked`, `markdown-it`) do not solve streaming repair or React rendering. Alternatives such as Markstream/Comark/Inkset are interesting for performance benchmarking, but switching libraries would discard Doolittle's existing safe URL/image/code integration without a proven product need.

Relevant references consulted:

- Streamdown docs/configuration/termination/GFM/math: `https://streamdown.ai/docs`, `/docs/configuration`, `/docs/termination`, `/docs/gfm`, `/docs/plugins/math`
- React Markdown alternatives benchmark: `https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/`
- Building Streamdown: `https://haydenbleasel.com/writing/streamdown`

Actionable patterns:

1. Keep Streamdown; use its plugin architecture before considering alternatives.
2. Defer expensive highlighting/diagram rendering until fences close; lazy-load grammars/renderers.
3. Treat incomplete output as a first-class visual state, but do not animate or reflow settled blocks.
4. Benchmark with realistic long answers (20k+ chars, multiple code blocks/tables), not only short examples.

### Message reading and actions

Best-in-class chat UX treats assistant answers as documents, not bubbles. Long-form content needs readable line length, small heading scale, horizontal-safe tables/code, quiet but discoverable message actions, stop/regenerate, edit/retry, and scroll control that does not fight the user. User messages can remain compact bubbles.

Relevant references consulted:

- shadcn AI Elements Message guidance: `https://ui.shadcn.com/docs/ai-elements/base/message`
- AI chat interface anatomy/patterns: `https://designify.design/blog/ai-chat-interface-design`
- LLM chat streaming system design: `https://completefrontend.com/system-design/problems/llm-chat-ui`

Actionable patterns:

1. Keep assistant full width and user compact/right aligned.
2. Put copy/retry/edit/read/branch actions in a coherent footer: quiet on desktop, visible on touch/focus.
3. Edit/regenerate are tree operations. Doolittle's branch-first model is compatible; the redesign should make that model legible rather than imitate destructive overwrite UX.
4. If variants are ever desired, the data model needs versions/branches. Do not design a carousel for data that does not exist.

### Tool-use and agentic run visualization

The dominant pattern is progressive disclosure: concise live status inline, collapsed successful steps by default, expanded or prominent errors, tool-specific iconography/targets, and the ability to audit arguments/results. Artifacts/canvases are separate durable surfaces when output is large, interactive, or meant to be revisited.

Relevant references consulted:

- Agent UX Patterns Catalog, intermediate state display: `https://agentforce.cloud/catalog/vol-13/`
- Cursor canvas announcement/docs: `https://cursor.com/blog/canvas`, `https://cursor.com/docs/agent/tools/canvas`
- AI chatbot UX tool-use transparency pattern: `https://www.aydesign.ai/blog/ai-chatbot-ux-design-patterns-2026`

Actionable patterns:

1. Show the current action honestly during gaps; do not expose raw chain-of-thought or invent progress.
2. Merge today's parallel embedded-tool/receipt representations into one normalized invocation timeline.
3. Use typed detail renderers only when the payload contract proves the type; unknown output stays safely preformatted/raw.
4. Treat artifacts as durable references. Chat should show compact artifact cards and open the correct inspector/canvas surface rather than dumping large content inline.

### Citations and evidence

The strongest citation UX is progressive depth: claim-adjacent chips, hover/focus/tap preview with title/domain/excerpt, and a full source browser/audit. A bottom-only bibliography is simpler but weak for long answers. Fake or unanchored citations are worse than none.

Relevant references consulted:

- How to Design AI Citations & Sources UX: `https://aiuxplayground.com/guides/how-to-design-ai-citations`
- ChatGPT vs Perplexity citations comparison: `https://aiuxplayground.com/teardowns/compare/trust-privacy-settings`
- RAG citation patterns: `https://www.redhopai.com/guides/rag-citations/`

Actionable patterns:

1. Doolittle can immediately promote existing web-search results into a first-class source tray because `webSearchResults` already extracts title/url/excerpt/publish date (`message-output.ts:404-434`).
2. Claim-level inline citations require new projection: stable source IDs and claim spans or ordered citation references. Do not infer them from URL mentions.
3. Citation chips must be focusable semantic controls with keyboard/touch access, not hover-only affordances.

## Target architecture

### Principle

Keep canonical assistant prose as Markdown for interoperability, but stop forcing all machine evidence through that string. Introduce a normalized **chat presentation model** at the client boundary, then extend transport/storage additively so richer parts become durable facts rather than renderer guesses.

### Presentation model

Introduce a renderer-owned type along these lines (names can shift during implementation):

```ts
type ChatPresentationPart =
  | { type: "text"; id: string; markdown: string; streaming?: boolean }
  | {
      type: "reasoning";
      id: string;
      status: "streaming" | "complete" | "unavailable";
      text?: string;
    }
  | { type: "tool-invocation"; id: string; invocation: ToolInvocation }
  | { type: "citation"; id: string; sourceIds: string[]; label?: string }
  | { type: "artifact"; id: string; artifact: ArtifactReference }
  | { type: "attachment"; id: string; attachment: AttachmentReference }
  | {
      type: "notice";
      id: string;
      tone: "info" | "warning" | "error";
      text: string;
    };

interface ChatPresentationMessage {
  id: string;
  runId?: string;
  role: "user" | "assistant";
  createdAt: string;
  status: "streaming" | "complete" | "stopped" | "error" | "waiting";
  parts: ChatPresentationPart[];
  attachments: ManagedAttachmentDescriptor[];
  contextCapsule?: ChatContextMessageCapsule;
  memoryMatch?: MemoryMatchSnapshot;
  sources?: SourceReference[];
  legacyContent: string; // compatibility, copy, search, fallback
}
```

`ToolInvocation` should be the union/normalization of today's embedded `ToolActivity` and runtime `RunToolActivity`: stable id, action, label, target, phase/status, timestamps/duration, input summary, output blocks, error, origin, paths, command, exit code. Output blocks should be typed as `text`, `markdown`, `code`, `diff`, `json`, `console`, `sources`, or `artifact-ref` only when evidence supports that type.

Migration path:

1. **Round 34 adapter:** derive `ChatPresentationMessage` client-side from existing `DisplayMessage + RunReceipt`. Keep `legacyContent` authoritative. The adapter invokes `parseAgentMessage` for old embedded events and normalizes receipts without changing transport.
2. **Round 35 contract additive projection:** extend server/run events and history responses with optional structured metadata/parts. Existing clients must continue to work with `text`; new fields are additive and versioned. Persist enough metadata in history to rehydrate citations/artifact references; do not persist provider-private reasoning or secrets.
3. **Round 36 consolidation:** once durable parts exist, legacy embedded-event parsing becomes a compatibility branch only.

### Format renderer registry

Create a small registry rather than scattering `if` chains through transcript components. Each renderer receives a typed block plus streaming context and owns its loading/empty/error state.

| Format/block          | Renderer                                                                        | Notes                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Markdown/prose        | `MessageMarkdown` (Streamdown)                                                  | Continue one safe pipeline; add plugin configuration and custom components centrally                        |
| Fenced code           | `MessageCodeBlock`                                                              | Keep existing chrome; extend languages/actions carefully; plain while incomplete                            |
| Diff                  | Diff-capable code renderer now; structured multi-file diff later                | Existing +/- line treatment is good; multi-file review belongs in inspector/canvas or a typed diff artifact |
| Math                  | `@streamdown/math` + KaTeX                                                      | Use `$$` syntax initially to avoid currency false positives; load KaTeX CSS deliberately and scope styles   |
| Mermaid               | `@streamdown/mermaid` or custom renderer through Streamdown `plugins.renderers` | Render on demand or after fence completion; strict security config, truthful error fallback                 |
| CJK text              | `@streamdown/cjk`                                                               | Add only after validating bundle/behavior; improves emphasis/autolink boundaries                            |
| Tables                | Streamdown table + Doolittle CSS                                                | Keep copy; consider download/fullscreen only if consistent with quiet chrome                                |
| Images in Markdown    | `MessageImage` evolution                                                        | Keep HTTP(S)-only/no-referrer policy; add consistent frame, click-to-inspect only if a safe viewer exists   |
| Console/stdout/stderr | `ConsolePayload` extracted from `ToolPayload`                                   | Preserves preformatted text, tail bounds, copy, scroll containment                                          |
| JSON/structured data  | `StructuredDataPayload`                                                         | Initially pretty-printed/collapsible raw JSON; a tree viewer only when needed                               |
| Sources/citations     | `SourceTray` + `CitationChip`                                                   | Source tray from existing extraction now; claim chips only after projection exists                          |
| Attachments           | `AttachmentCard`                                                                | chips now; previews require secure content/projection endpoint                                              |
| Artifacts             | shared artifact card/body adapted from `ArtifactViewer`                         | compact in chat, full view in inspector/orchestration surface                                               |
| Wallet activity       | existing `WalletActivityCard`                                                   | register as a domain card rather than special-case placement                                                |
| Errors/notices        | existing `ChatNotice`/StateSurface patterns                                     | honest state, retry where supported                                                                         |

Renderer selection must be **contract-first, content-sniffing second**. The existing prose allowlist is correct: shell transcripts, file contents, diffs, fetched bodies, and unknown output must never be guessed into Markdown.

### Streaming composition

1. Live text deltas append only to the active text part keyed by `part_id`. The server already emits `part_id: "assistant-text"`; preserve that key in the client adapter even though it is currently constant.
2. Run events update a separate activity timeline for the same run. The message composer interleaves or places it according to part order, never by reparsing the text.
3. Incomplete code fences render plain monospace with a streaming badge. Highlight once complete; Mermaid/math similarly defer expensive rendering.
4. Use Streamdown animation only if it can be disabled for reduced motion and does not replay settled blocks. The current `animated={false}` is safe but visually flat; round 34 can evaluate a subtle token fade behind `prefers-reduced-motion` rather than making motion a status signal.
5. Terminal completion switches the active parts to static mode and performs a final normalization pass. Partial output remains visible on stop/error, with state shown by the receipt/notice rather than destructive replacement.
6. Copy behavior for incomplete blocks needs a deliberate decision: either disable copy until closed or label it “Copy partial code.” Do not silently present partial code as final.

### Evidence, citations, reasoning, artifacts

- **Reasoning:** render only actual provider/runtime reasoning content if a future contract carries it. Otherwise show status (“Thinking”/“Planning”) and elapsed evidence exactly as today. Do not expose chain-of-thought substitutes or fabricate summaries without a labeled summarization projection.
- **Citations:** phase 1 extracts existing web-search results into a `SourceTray` associated with the assistant turn. Phase 2 adds stable source IDs and claim references to the server/projection contract, then renders inline chips with popovers. Fall back to the tray when claim mapping is absent.

  Current evidence proves only that sources were retrieved during the turn. Inline chips require an additive terminal/history projection with: durable source records (`id`, title, canonical HTTP(S) URL, optional excerpt/date, producing invocation); final-text references keyed by `partId` with either UTF-16 `start`/`end` offsets or explicit ordered markers plus the supporting `sourceIds`; and validation that every referenced source exists and every span/marker matches the terminal text. Dangling or unverifiable references must be dropped. Bare URLs, Markdown links, result ordering, or repetition of tool `userFacingText` are not sufficient claim correlation.
- **Artifacts:** factor the secure rendering lessons from `ArtifactViewer` into reusable artifact body/card components. Chat should render compact references and open full artifacts in the inspector or relevant workspace. A chat artifact contract does not currently exist; do not wire codegen artifacts into chat without provenance.
- **Attachments:** current descriptors are insufficient for previews. Add a privileged, bounded attachment content/preview route or projection with explicit MIME/type admission. Images can preview; audio/video use native controls when captions/availability are truthful; documents initially open details/text extraction rather than pretending to be a universal viewer.

### Visual language

Preserve the current restrained messenger architecture:

- assistant answer as document, user as compact bubble;
- one reading column, with wide tables/code scroll-contained rather than breaking layout;
- quiet focus outlines per `docs/interface.md`; no glow or thick frames;
- activity rows use small status marks, mono metadata, progressive disclosure, and semantic color only for state;
- sources/citations use small text chips/cards, not noisy badges;
- touch targets remain 44px where coarse pointer rules apply;
- reduced motion gets static states; forced colors use system colors.

## Phased implementation plan

Round boundaries are product slices; clusters inside each round are PR-sized ownership boundaries suitable for parallel builders. Every cluster includes focused tests in `tests/` and visual inspection of affected surfaces. Shared type names should be landed first in a small contract PR within each round to avoid parallel drift.

### Round 34 — presentation model + format foundation

**Goal:** make the current transcript render through a normalized presentation model and close the highest-value format gaps without changing runtime behavior.

1. **34A — chat presentation adapter (lands first)**
   - Ownership: `apps/desktop/src/renderer/chat/models.ts`, `apps/desktop/src/renderer/chat/chat-presentation.ts` (new), `useChatConversationState.ts`, `useChatRunLifecycle.ts`, focused adapter tests.
   - Add `ChatPresentationMessage`, part types, source/reference types, and a pure adapter from `DisplayMessage + RunReceipt`.
   - Preserve legacy content/copy/search behavior and embedded-event compatibility.
   - No visual redesign in this PR beyond using the adapter.

2. **34B — Markdown format expansion**
   - Ownership: `apps/desktop/src/renderer/components/message-markdown.tsx`, `MessageCodeBlock.tsx`, `message-code-highlight.ts`, `message-content.css`, `apps/desktop/package.json`, `tests/boundary/desktop-message-content.test.tsx`.
   - Add/evaluate `@streamdown/math` and KaTeX styles; add/evaluate `@streamdown/mermaid` with secure deferred rendering; consider `@streamdown/cjk` after bundle/behavior review.
   - Centralize plugin configuration, table controls, image/code mappings, reduced-motion animation choice, incomplete-copy semantics.
   - Add fixture tests for tables/task lists/footnotes/math/mermaid fallback/incomplete fences and visual inspection in light/dark.

3. **34C — transcript message shell composition**
   - Ownership: `ChatMessage.tsx`, `ChatTranscript.tsx`, `chat-transcript.css`, `Welcome.tsx`, transcript-focused tests.
   - Render parts from 34A instead of direct strings; introduce consistent answer/evidence/notice ordering.
   - Improve date/time grouping only if derived solely from existing `createdAt`; no fake versioning.
   - Make message action footer coherent and touch-visible while preserving overflow/context-menu parity.

Parallel safety: 34A must merge first. 34B and 34C can proceed in parallel because 34B owns the Markdown renderer and 34C owns message composition; both depend only on the adapter types.

### Round 35 — evidence, citations, media, and tool visualization

**Goal:** make agent work auditable and rich without overwhelming the answer.

1. **35A — unified tool/run activity model and cards**
   - Ownership: `components/ToolActivityGroup.tsx`, `components/tool-activity-details.ts`, `chat/run-activity.ts`, `chat/RunReceiptView.tsx`, `chat/chat-activity.css`, tool-output tests.
   - Normalize embedded and runtime activity into `ToolInvocation`; deduplicate receipt vs embedded rendering.
   - Extract reusable `ConsolePayload`, `DiffPayload`, `StructuredDataPayload`; keep conservative markdown allowlist.
   - Improve concise summary labels, error-first disclosure, per-tool icons/targets, copy actions, accessibility.

2. **35B — sources and citation projection**
   - Ownership: `components/message-output.ts` source extraction, new `components/sources/*`, `message-markdown.tsx` citation chip mapping, server projection files only if contract work is included, citation boundary tests.
   - Phase 1: first-class source tray from existing `webSearchResults` evidence.
   - Phase 2: additive contract for stable source IDs/claim references; inline chips with keyboard/touch popover and full audit tray.
   - Never infer claim mapping from bare URLs.

3. **35C — attachment and artifact rendering**
   - Ownership: `MessageAttachmentList.tsx`, `useChatAttachments.ts`, `components/ArtifactViewer.tsx` refactor, new shared `components/media/*` or `components/artifacts/*`, relevant server attachment routes/contracts.
   - Design secure attachment preview/projection; render image/audio/video/document cards according to actual capability.
   - Factor artifact body/card rendering for reuse; define chat artifact references before displaying artifacts in chat.
   - No raw file-path or credential leakage; use preload/API policy boundaries.

Parallel safety: 35A owns activity model/UI, 35B owns sources/citations, 35C owns media/artifact files. A small additive shared-contract PR for citation/attachment/artifact reference types should land before the parallel UI work.

### Round 36 — application polish and composer/conversation depth

**Goal:** make Doolittle feel like a complete AI chat application rather than a capable transport demo.

1. **36A — composer input richness**
   - Ownership: `ChatComposer.tsx`, `composer-design.css`, `useChatAttachments.ts`, `VoiceComposerButton.tsx`, `PromptLibrary.tsx`, composer tests.
   - Add paste/drag-drop attachments if the native/import path supports them safely.
   - Improve attachment draft previews, completion presentation, context/memory details, model/route legibility, compact-height behavior.
   - Preserve queue/steer honesty and quiet focus treatment.

2. **36B — conversation actions and management UX**
   - Ownership: `MessageActions.tsx`, `ChatTranscript.tsx`, `ChatPage.tsx` branch-action wiring, `ChatHeaderChrome.tsx`, sidebar/history files only where needed.
   - Surface retry/regenerate/edit/branch/read/copy coherently; consider export/share only if a real local capability exists.
   - Decide whether thumbs/feedback is in scope; it requires persistence and must not be a dead control.
   - Improve branch discovery and empty/error/loading states. Do not promise variant carousel without versioned data.

3. **36C — agentic state integration, accessibility, performance, release hardening**
   - Ownership: `RunReceiptView.tsx`, `ChatComposer.tsx` operational status section, approvals/input panels, scroll/focus files, performance tests, visual acceptance.
   - Align live status, receipt, composer status, approvals, input requests, degraded/stall states into one understandable run narrative.
   - Validate keyboard navigation, screen-reader names/live regions, reduced motion/transparency, forced colors, narrow widths/heights, long outputs, many tools, multi-MB transcripts.
   - Benchmark streaming rendering with realistic long Markdown and tune block memoization/highlighting.

Parallel safety: 36A owns composer, 36B owns transcript actions/conversation management, 36C owns run-state integration and hardening. `ChatComposer.tsx` overlaps between 36A/36C, so those two should either be sequenced or explicitly split by section before parallel execution.

## Explicit non-goals and guardrails

- Do not replace Streamdown without benchmark evidence that alternative correctness/performance outweighs migration cost.
- Do not render arbitrary HTML artifacts unsandboxed, widen image URL policy, or render unknown tool output as Markdown.
- Do not expose or synthesize chain-of-thought. Reasoning UI requires an explicit safe contract.
- Do not design feedback, sharing, variants, or artifacts as dead buttons when no data/capability exists.
- Do not flatten steering semantics: attachments/capsules/commands remain next-turn queue items unless the backend contract changes.
- Do not add thick focus frames/glows or card-heavy row decoration contrary to `docs/interface.md`.
- Do not repeatedly run the full suite during implementation; use focused boundary tests plus deliberate visual inspection, then broader gates at release points.

## Recommended immediate next step

Round 34 should start with **34A**, because every later enrichment depends on a normalized presentation boundary. In parallel after the types land, **34B** can upgrade format rendering while **34C** modernizes message shell composition. That combination delivers visible enrichment quickly without destabilizing runtime transport or history compatibility.
