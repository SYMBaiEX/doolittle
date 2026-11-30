# Changelog

All notable changes to Doolittle are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and the project tracks the
ElizaOS 2.0 beta line.

## [Unreleased]

## [0.1.5] - 2026-11-30

The update-install repair release. The v0.1.4 rollout exposed a defect in
the install path itself: clicking "Install and restart" closed the window
but the installer aborted because the application never finished quitting,
leaving the update permanently uninstalled until a force-close intervened.

### Fixed

- **Update installs can no longer strand on the quit gate.** The graceful
  shutdown wait is now bounded — after ten seconds without runtime
  confirmation the application quits anyway, since an application that
  cannot quit is worse than a degraded shutdown. Runtimes also begin
  stopping _before_ the install termination arrives, so the installer
  meets an already-draining process instead of a cancelled quit
  (50188a59).
- **Stale install offers are refused.** A download marker at or below the
  running version — debris from an install that already happened — is
  cleared at startup and on every update check, so the freshly updated
  app no longer offers to install the version it is already running
  (50188a59).

## [0.1.4] - 2026-11-30

The chat redesign release. Eight rounds rebuilding the conversation
surface into a proper AI chat application — typed evidence, honest
citations, real attachment previews, a rich composer, and conversation
management that respects multi-bot ownership — every part of it
visually proven by a full capture matrix before release.

### The enriched chat

- Tool output renders as typed evidence instead of raw text: console
  blocks with stream-aware chrome, diffs rendered as diffs, collapsible
  readable JSON, markdown prose, and source link cards — copy actions
  always preserve the exact source payload (#436).
- Markdown gains GFM tables with copy control, task lists, strikethrough,
  footnotes with working navigation, and autolinks, all inside the
  existing link-safety pipeline. Partial streamed code honestly reads
  "Copy partial code" (#437).
- One honest activity card system across chat, run receipts, and the
  session inspector — the third parallel renderer is deleted. Live runs
  render the same typed blocks as settled evidence; action-only
  completions read "Returned" rather than overclaiming; failed rows
  pre-expand without overriding user collapse; embedded timeouts surface
  "Command timed out." (#441, #447).
- Assistant answers that drew on web evidence carry a Sources tray:
  validated links with titles, hosts, and excerpts, collapsed by default
  and keyboard-accessible. Inline claim-level citations are deliberately
  not fabricated — the evidence proves retrieval, not claim support
  (#440, #442).
- Attachments come alive: images lazy-load inline near the viewport,
  audio and video get native controls without autoplay, text documents
  offer a bounded explicit preview with honest truncation notes, and
  tampered or missing reads degrade honestly — every byte SHA-verified
  before leaving the main process (#449).
- Paste or drop files directly into the composer, with verified image
  thumbnails on draft attachments and honest limit handling (#457, #460).
- The transcript composes normalized presentation parts end to end — no
  more reparsing embedded JSON — with progressive disclosure and visible
  copy controls (#433, #438).
- Task-list checkboxes in rendered markdown expose their item text as
  accessible names (#463).

### Conversation management

- Search honestly merges local title matches with full-text message
  hits; message evidence is labeled as message evidence, never
  fabricated into titles (#456).
- Multi-bot ownership fixed end to end: conversation detail actions —
  transcripts, usage, rename, export — route through the owning bot
  instead of silently reading the wrong one (#458).
- Chat history groups by date (Today, Yesterday, Previous 7 days, Older)
  with legacy preference migration, plus full keyboard navigation
  (#459).
- The narrow-viewport transcript overflow is fixed — verified with
  measured geometry, regression-tested (#461).

### Sign-in and credentials

- Codex manual paste accepts the complete localhost callback URL in any
  shape users actually copy it — full URL, code-plus-state fragment,
  query-shaped input, or bare code — and OAuth failures preserve
  sanitized diagnostics instead of collapsing to generic copy (#432).
- Custom OpenAI-compatible endpoints now use pool-selected credentials
  for discovery and runtime, fail closed when a pool account is
  unusable, and no longer risk leaking endpoint-scoped keys back to
  api.openai.com through SDK session affinity (#434).

### Architecture and upstream alignment

- Desktop main process decomposed in four verified zero-behavior-change
  extractions: API allowlist policy, desktop-control IPC registration,
  application menu construction, worker provider-access mediation
  (#443, #444, #445, #446).
- Upstream contribution analysis for the Claude CLI provider documented
  with evidence: live upstream already fixed Node spawn and tool
  suppression; what remains is spec-intentional or Doolittle-specific
  (#455, docs/upstream-claude-cli-contribution.md).
- Dependency audit checkers learned the `@types/` shadow convention for
  type-only imports (#463).

### Factory and test infrastructure

- Worktree verification is now correct by construction: the overlay
  script replaces lossy whole-directory symlinks so workspace imports
  resolve into the worktree's own checkout — eliminating the phantom
  failure class that taxed every round (#448).
- Install completeness audit physically verifies every static import
  resolves in the install chain, wired into acceptance gates (#452).
- Scroll-pin end-to-end flake root-caused and fixed with the polled
  repaint idiom (#453).

### Verification

- The full redesigned chat is visually proven: a published capture
  matrix covers typed blocks, GFM, the Sources tray, and attachment
  previews across light/dark and wide/narrow viewports, using real
  native file-picker imports — not fabricated fixtures (round 38,
  evidence at swf-pr-assets/round38).

## [0.1.3] - 2026-11-29

Six rounds of harness reliability, run observability, and review depth —
the release that answers the failures users actually hit: silent runs,
opaque deaths, raw markdown dumps, sign-in friction, and settings that
jumped. First release delivered through the in-app updater.

### Chat run feedback

- The composer narrates live: "Thinking", "Running shell command",
  "Reading file" with elapsed time and quiet target detail, replacing the
  static "working" label. Priority states (approvals, cancellation) still
  preempt; honest fallback when no granular evidence exists.
- Stalled runs surface honestly: after three minutes without meaningful
  activity, composer and transcript show "Still running" with minute-level
  copy — never aborted, never misrepresented, clearing when activity
  resumes.
- Run failures carry their real finalized detail instead of the generic
  "The response could not be completed".
- Queued runs journal their waiting periods, so late subscribers can see
  why a run is waiting.
- The composer elapsed clock no longer freezes in hidden windows.

### Tool output

- Authored-prose tool results (web search, research, consult,
  session search) render as formatted markdown — headings, links, tables —
  through a shared safe configuration. Shell output, file contents, diffs,
  errors, and machine payloads remain preformatted; `javascript:` URLs
  render as inert text.
- Successful tool results prefer authored `userFacingText` over machine
  JSON where the plugin provides both.
- Tool activity carries honest detail: workspace-confined file targets and
  collapsed shell previews, failing closed on ambiguity or secrets.

### Steer

- You can steer an active continuation run: plain-text input offered to
  the run takes effect at the next continuation pass, clearly labeled as
  user-authored. The composer always says which thing happened — steered,
  queued, or retained — and never claims the model obeyed.
- Steer is durable before admission, drains only at whole-pass
  boundaries, and unconsumed steer is honestly reported.

### Continuation supervision

- Supervisor notices no longer impersonate the agent: the agent's own
  words remain the reply; supervision context travels through status
  channels.
- Inverted-completion false positives fixed — "No work remains" no longer
  triggers continuation loops.
- Exact repeated no-progress passes (same failing evidence twice in a
  row) stop the loop instead of burning tokens to the pass cap.

### Review

- Per-hunk accept/reject on structured patches: stage, discard (with
  destructive confirmation), or unstage individual hunks — regression-
  proven against real Git for non-contiguous application, atomic failure
  on overlapping hunks, and correct handling of renames, binary files,
  and partial patches.

### Approvals

- Approval rules are manageable end-to-end: settings CRUD UI, "Always
  allow" in review with exact-match rules and fail-closed sequencing, and
  the desktop main-process policy that had blocked the endpoints entirely.
- Strict validation for operations log-limit input.

### Providers and sign-in

- Codex in-app sign-in repaired: the OAuth flow executes on the host
  correctly; Claude Code readiness no longer tied to legacy credential
  shape; provider-specific paste validation no longer leaks across
  providers.
- Custom endpoint routing on the Models page: free-text model ID, custom
  base URL, write-only API key held in vault/pool rather than persisted
  settings.

### Reliability fixes

- New-chat creation no longer fails against a 15-second synthetic timeout
  racing native dialogs — cancellation propagates atomically instead of
  orphaning conversations.
- Settings pages no longer jump on theme change: status announcements
  leave the layout flow entirely while remaining audible to screen
  readers.

### Upstream alignment

- Text-model routing migrated to upstream `ELIZA_BRAIN_PROVIDER` dynamic
  dispatch — provider selection applies without restart, strict-pin
  failures surface actionable copy. RESEARCH routing retained.
- Beta-era planner completion shim retired; upstream owns the legacy
  compatibility lane.
- Dead coding-agent facade methods removed after full consumer audit.
- Text-generation model types deduplicated to the upstream constant.

### Tool activity

- Sub-second tool completions echo in completed tense for 1.2 seconds —
  fast shell/file actions are now actually visible instead of flashing
  past. Presentation-only; completed tools are never shown as running.

## [0.1.2] - 2026-11-27

Six rounds of design, architecture, and benchmark-gap closure across the
desktop and terminal surfaces — plus the updater revival that makes this
the first release whose installs can update themselves.

### Updating

- The updater is live: the desktop client actually checks for updates now.
  **v0.1.1 installs never self-update** — this release must be installed
  manually once; every release after it updates in place.

### Desktop

- Chat interaction rebuilt: scroll-pinning survives resize and reflow,
  composer and transcript coordinate focus honestly.
- Dialog and focus consolidation: modal focus is trapped and restored
  correctly across every dialog surface.
- Platform polish: desktop shell behaviors across macOS and Linux
  (round-22 platform cluster).
- Design system foundation: canonical button, focus-treatment, and
  empty-state contracts now govern every surface; numbered spacing-token
  debt removed; resize handles discoverable at rest.
- Visual hierarchy restored on work surfaces: review and orchestration
  read at three type levels instead of a uniform wall of small text;
  geometry derives from theme tokens rather than hardcoded values.
- Editor file integrity: save conflicts resolve through explicit
  overwrite/reload instead of a dead end; reads are capped and
  binary-safe; deleted-file saves can be recreated deliberately.
- Project manager feedback: editor submit failures surface inside the
  editor, partial multi-adds report honestly, destructive actions
  confirm first.
- Review queue freshness: visibility-aware polling, duplicate-save
  guards, serialized comment mutations — the wait-and-decide surface
  actually updates while you watch.

- Session attention indicators: rows show at a glance which agent needs
  input (accent+halo) versus which is working (muted) — derived passively
  with zero new polling.
- Per-turn aggregate labels in chat: quiet `N tool calls · N files · Ns`
  summaries on settled turns.
- Chat markdown repaired: list bullets render again at every nesting depth
  (a Tailwind scanning gap meant the marker styles were never generated),
  blockquotes carry a quiet left accent, headings differentiate on a
  consistent modular scale.
- Structured review patches: per-file sections, hunk headers, and dual
  old/new line numbers replace flat diff text.
- Approval UX: ⌥A/⌥D keyboard accelerators with discoverable hints, and
  waiting-time visibility with a quiet stale-warning edge.
- Empty states canonicalized across every surface (~29 in one contract)
  with honest activational actions — New automation/plan/task offered only
  when creation is genuinely available.
- Status colors follow the design constitution: failures read danger,
  pending reads warning, ordinary success stays neutral.
- Composer honesty: sending during an active run visibly queues instead of
  implying steer the runtime does not yet support.
- Project icons render real glyphs; settings and orchestration chrome
  polish throughout.

### Terminal (CLI and setup wizard)

- Measured contrast failures fixed: cockpit header and selection surfaces
  (invisible 1.04:1 ivory selection), wizard selection rows, and a
  black-on-black sidebar in five of twelve themes.
- Terminal color policy central: NO_COLOR/FORCE_COLOR precedence,
  light-terminal detection, ASCII glyph fallbacks in non-UTF-8 locales —
  byte-identical output in UTF-8 environments.
- Blessed-tag injection closed: session titles, job prompts, and
  supervision details can no longer smuggle markup into chrome.
- Transcript semantics: tool actions persist in the transcript and export
  instead of vanishing; errors carry explicit tone and authorship; long
  output folds with an expansion affordance.
- Wizard overlays no longer render gray — a transparent frame was
  blend-corrupting every overlay; chrome derives from the live theme.
- Cockpit geometry: scanable rail with progressive disclosure, grouped
  command discovery, width-aware control deck.

### Architecture

- Execution imports canonicalized, validators centralized (eleven regex
  copies eliminated), contracts purified, environment-secret boundary
  enforced.
- CI migrated to dedicated runners with parallel lanes; test readiness
  hardened across the matrix.

- Terminal capabilities canonical in `@doolittle/agent`; CLI and bootstrap
  consume one implementation.
- Persistent approval-rules backend: exact/prefix command patterns with
  scoped narrowing — "always allow this" foundations for a future UI.
- Settings writes validated server-side with atomic rejection; execution
  imports canonicalized; validators centralized.

## [0.1.1] - 2026-11-26

Twenty evidence-driven hardening rounds across every terminal surface, each
defect confirmed by reproduction before fixing.

### Cockpit (terminal chat)

- Input focus ownership: printable typing is never lost — keystrokes during
  busy turns buffer and replay in order (previously vanished entirely).
- Full transcript retention with scroll-pin reconciliation: bottom pinning
  survives resize and too-small-terminal transitions; deliberate scroll-up
  is never yanked back.
- Overlay semantics hardened: palette, help, and picker overlays coordinate
  input ownership; foreign output line-buffers instead of tearing rows.
- Layout, footer, and resize experience rebuilt; clean terminal state on exit
  (cursor, bracketed paste, mouse, alternate screen all restored).

### Setup wizard

- Fixed a hard crash (stack overflow) when pressing Down at the channels
  prompt — previously destroyed the entire in-progress setup session.
- Mouse clicks now confirm the option they visually select; Escape at the
  theme selector keeps the current theme instead of committing the preview.
- Ctrl-C inside text inputs exits as the footer promises; invalid timezones
  are rejected instead of written verbatim to config.

### Machine interface and plain shell

- `--json` output is now exactly one valid JSON document and `--json-stream`
  clean NDJSON end-to-end — operational noise no longer contaminates stdout.
- Background jobs boot with onboarding state, capture stderr privately, are
  supervised through early-exit windows, and dead processes reconcile to
  failed instead of haunting the jobs list as forever-running.
- Empty stdin (EOF in pipelines) exits bounded instead of hanging forever.
- Offline provider outages no longer report false success; escape bytes stay
  out of piped stderr; token display truncation fixed.

### Infrastructure

- CI acceptance lanes split into concurrent CLI and desktop jobs.

### Changed

- Desktop chat follows the shared runtime's ordered run stream and resumes from
  the last received event after a disconnect.
- Desktop settings and workspace panels share keyboard-accessible tabs. Unused
  standalone panel variants were removed.
- Runtime routing shares model settings across provider adapters and uses
  ElizaOS turn error handling and web search results. Desktop ledgers share
  bounded reads and atomic writes.
- CLI entry points share one shutdown lifecycle. Cockpit startup owns its
  terminal resources, and one-shot commands finish writing output before exit.
- Chat run replay and live streaming share a bounded journal. Stream listeners
  subscribe to one run, and sequence numbers survive replay eviction.

### Fixed

- Desktop startup and ordinary chat avoid opening the Eliza credential vault.
  Explicit account connections load credentials when needed.
- macOS and Windows source installers bootstrap the CLI from the same workspace
  entry point and honor the configured data directory.
- Desktop packaging verifies runtime files, source provenance, and installer
  metadata through a single build entry point.
- Queued chats follow the bot that owns their conversation. Code, Review,
  and Work use the conversation's repository for reads and mutations.
- Desktop Retry coalesces repeated requests. Quit confirms named worker
  shutdown before stopping their engine.

## [0.1.0] — 2025-11-25

### Desktop release

- Added one-command, verified macOS ARM64, Windows x64, and Linux x64 desktop
  packaging with target-native runtime checks, an exact source/artifact
  manifest, portable SHA-256 sums, and updater SHA-512/size verification for
  every generated installer.
- Added a deterministic packaged-runtime dependency inventory and release gate
  that checks only emitted bundle bytes plus copied native packages, verifies
  their actual package identities, and stops for newly published unreviewed
  high-severity advisories.

### Fixed / Reliability

- Kept the MIT desktop runtime license-compatible by excluding the optional
  Telegram and WhatsApp native connectors from distributed binaries while
  preserving them for source installs, and by using the host's FFmpeg for
  Discord voice. Linux in-app updates now remain disabled until their metadata
  has an independently pinned signature, while signed Windows releases bind
  updater publisher metadata to the certificate's full subject identity.
- Upgraded the computer-use plugin's scoped Puppeteer runtime to 25.8.0,
  removing the vulnerable `extract-zip` closure from the shipped desktop while
  preserving the exact ElizaOS beta train. Provider CLI packages now use the
  audited Doolittle transport directly instead of importing the full Eliza
  Agent package into their published consumers.

- Refreshed the supported desktop and repository toolchain to current stable
  releases: Electron 43.4.1, Vite 8.2.2, Vitest 4.1.11, Nub 0.7.5, Biome
  2.5.9, PGlite 0.5.5, and their compatible companion packages. Monaco's
  renderer dependency is now constrained to DOMPurify 3.4.14, while the full
  ElizaOS runtime remains coherently pinned to the newest published beta train,
  `2.0.3-beta.7`.
- Preserved the selected project, workspace, and chat session across Chat,
  Code, and Work navigation. Chat turns now hold a workspace lease, stale
  cross-workspace requests are rejected, and terminal handoffs close only after
  their target chat has accepted the context capsule. Code and Work also retain
  their scoped file, pane, tab, search, task, and run focus across route swaps.
- Made gateway delivery outcomes restart-durable and safely idempotent. Failed
  outbound messages retain a private retry payload, expose a guarded desktop
  **Retry delivery** action, and can be resent without rerunning the agent or
  its tools; public history projections remain redacted.
- Isolated gateway conversation history by connector account across Slack,
  Discord, WhatsApp, Signal, and Telegram while preserving attributable legacy
  sessions. Missing-account ingress now receives a separate unattributed room
  instead of inheriting an attributed legacy session. Native Discord accepts
  valid attachment-only messages without relaxing bot, channel, direct-message,
  or mention policy.
- Kept reasoning effort atomic with provider and model selection in the chat
  composer, model settings, and header route controls. Unsupported models now
  clear stale effort explicitly instead of sending an invalid settings change
  that could make the route appear to revert.
- Made Responses API streams cancel their underlying gateway/model work when a
  consumer disconnects, and replaced millisecond message IDs with collision-
  resistant request identities.
- Propagated turn cancellation through explicit shell actions and slash-command
  terminal execution on local and remote backends, including Windows process-
  tree termination, suppressing buffered output after cancellation and
  revoking approvals created by a turn even when cancel races prompt delivery.
  Native workspace picker failures now preserve the current workspace and
  surface recoverable error feedback.
- Made desktop update installation single-flight in both the renderer and main
  process. Accepted restarts stay visibly locked while duplicate clicks are
  ignored, while synchronous throws and asynchronous provider errors remain
  retryable.
- Kept generated desktop skills and their metadata in writable user data while
  loading bundled skills from the signed application resources. The macOS
  release smoke test now uses absolute packaged paths and the same split, so it
  cannot write into or misresolve the sealed notarized bundle.
- Moved the desktop sidebar behind a dedicated, budgeted lazy boundary and
  tightened the initial renderer entry cap to preserve release-build headroom
  without changing mobile focus or navigation behavior.
- Kept attachment descriptors from imported session archives displayable while
  remapping them into an inert namespace, so `/retry` cannot substitute a
  same-ID local managed file for a binary that the archive intentionally omits.
- Marked persisted terminal tabs stale and closed when returning after a real
  workspace switch, preventing disposed PTY session IDs from appearing active
  or being polled and clearly prompting the user to start a new shell.
- Kept optimistic Review notes available when the runtime is offline and made
  persistence feedback truthful when browser storage is also unavailable,
  instead of claiming a window-only note was saved locally.
- Bounded cached MCP schema-description responses and their slash-command
  equivalent to 20 tools, rejecting non-finite, fractional, duplicated, or
  oversized limits before any cached catalog serialization.
- Made Browser evidence handoffs await the destination chat transition before
  reporting success, preserving editable evidence when navigation is rejected
  or fails and preventing duplicate sends while one handoff is pending.
- Returned native pairing and authorization responses through Discord, Slack,
  Signal, and WhatsApp with their original account, channel, thread, and reply
  context, while avoiding duplicate replies after an agent turn has completed.
  Signal group authorization replies are sent privately to the originating
  sender because the pinned connector drops quote context from group sends.
- Kept gateway home routes independent per connector account, and made Slack
  mention/self filtering use the active account's bot identity instead of the
  default workspace identity.
- Captured resize pointers across embedded Browser previews and reliably
  restored cursor and selection state after release, cancellation, capture
  loss, or unmount.
- Added explicit confirmation before permanently stopping and removing a local
  sandbox, with duplicate-submit protection and automatic dismissal when the
  sandbox panel is no longer active.
- Made native conversation deletion compensating and rollback-safe. Partial
  Eliza memory failures during `/undo`, `/retry`, or `/compress` now restore the
  authoritative transcript, retries validate attachments before deletion, and
  failed replacements remove any summary they created instead of leaving
  native and projected history out of sync. Failed retries also remove their
  partial replay memories, restore the exact prior projection, and regenerate
  embeddings for every restored native message.
- Isolated pairing approvals by connector account across Slack, Discord,
  Signal, WhatsApp, and Telegram. Native Slack now honors the active account's
  mention and bot policy without double-routing app mentions, while Signal
  preserves its configured group-message policy before gateway authorization.
- Allowed remote Slack and WhatsApp callbacks to reach their protocol-native
  signature or verification-token checks without weakening Doolittle API auth;
  missing signing secrets now fail closed, Slack rejects replayed timestamps,
  every other webhook remains private, and public provider paths cannot be
  intercepted by runtime plugin routes or an unavailable automation service.
- Made signed Slack and WhatsApp callbacks acknowledge only after their full
  normalized payload is durably queued, while agent execution continues on a
  gateway-owned lifecycle. Exact provider retries coalesce, queued work resumes
  after restart, and crash-ambiguous claimed work is exposed as interrupted
  instead of being automatically run twice.
- Kept Chat's reasoning-effort selector synchronized with the active runtime
  after a model-route update, even while the model catalog cache is still
  fresh.
- Made paused webhook automations reject without executing or creating a run
  receipt, while preserving explicit operator `runNow` behavior and binding
  successful webhook dispatch to its exact persisted token and receipt.
- Limited reusable desktop release workflows to the signing secrets required
  by their operating system; Linux receives none, Windows receives only its
  certificate pair, and macOS receives only its signing and notarization set.

### Platform

- Removed benchmark, distribution, and modeling placeholder workspaces with
  their metadata-only projections; checked-in generated skill residue; and an
  internal planning contract that had no runtime consumers. Generated skill
  bookkeeping is now local-only, and public tests use neutral fixtures.
- **Aligned the complete ElizaOS runtime train on `2.0.3-beta.7`**:
  `@elizaos/core`, `@elizaos/agent`, `@elizaos/skills`, `elizaos`, shared, and
  published official plugins now resolve to one exact beta through root
  overrides and an acceptance check. Doolittle's private
  `@doolittle/plugin-sql-relationships@0.1.0` compatibility wrapper remains
  layered over the same official `@elizaos/plugin-sql@2.0.3-beta.7` package.
- **Completed the native message-lifecycle migration**: normal chat turns now
  enter `DefaultMessageService` directly. Removed the parallel regex
  classifier, direct informational/profile/soul model bypasses, local-intent
  pre-executor, and post-planner rescue executor. Doolittle retains only
  product shell/session projection, provider readiness, and post-action
  mutation-receipt safety around the SDK-owned lifecycle.
- Removed post-migration source debris: obsolete private barrel files,
  superseded provider and terminal helpers, duplicate CLI job rendering,
  retired delegation types, redundant contract aliases, and the Claude Code
  status compatibility facade. Supported one-time user-data import paths remain
  intact for upgrades from older Doolittle installations.
- Completed a repository-wide migration cleanup: removed the stale chat-turn
  tscheck fixture, consolidated provider settings, plugin record IDs, and
  autocoder workflow lifecycle helpers, repaired source/documentation paths,
  declared application-owned runtime dependencies, and added guards for local
  documentation links and contract paths.
- Split Doolittle context into official always-on core and context-routed
  workspace/operations providers. Selected-project grounding now resolves
  through the SDK session envelope.
- **Made Eliza Trigger Tasks the only automation authority**. Job definitions,
  lifecycle, manual/webhook dispatch, conditions, action execution, and durable
  run receipts now flow through SDK tasks; command, diagnostics, activity, and
  provider consumers no longer fall back to the retired local scheduler.
- Adopted the official agent orchestrator, skills plugin, database trajectory
  logger, `SandboxManager`, SDK action-result mutation receipts, and runtime
  command catalog. Removed the dormant custom orchestrator and natural-language
  regex routing shadows.

### Added

- **Provider-aware prompt caching** for Doolittle-owned model calls
  (`runtime/prompt-cache`): lossless stable/volatile segmentation emitting SDK
  `promptSegments` + `providerOptions`, deterministic versioned cache keys, and
  cache metrics surfaced in `/status`.
- Full SDK adoption: self-awareness provider, `/research` deep-research action,
  tool-audit hook, autonomous triggers, a recurring maintenance task, and
  per-ModelType sampling settings.
- Git-backed workspace checkpoints with protected-data filtering, automatic
  pre-write safety snapshots, recovery snapshots before restore, explicit
  confirmation, and a desktop Changes panel.

### Desktop

- Added opt-in background lifecycle, privacy-safe completion notifications, and
  an explicit signed-update flow using generated `app-update.yml` metadata.
- Replaced plain terminal transcript rendering with an xterm-based interactive
  PTY surface, while retaining bounded command and IPC policy.
- Added runtime-backed slash-command completion, the unified activity center,
  durable per-thread drafts and queues, conversation branching and portable
  archives, managed dictation, read-aloud, multi-folder project resources, and
  project-aware global search.
- Added native Windows, macOS, and Linux release workflows. Tagged Windows
  releases require Authenticode signatures; tagged macOS releases require
  signing and notarization credentials; every workflow smoke-tests the bundled
  runtime before publishing artifacts.

### Security

- Replaced direct JSON persistence across desktop, gateway, credentials,
  configuration, product services, Skills Hub, media/web artifacts, and
  trajectory tooling with Eliza's public atomic JSON writer. Acceptance now
  blocks ordinary direct JSON writes while preserving staged multi-file imports
  and newline-delimited datasets.
- Migrated autocoder secrets from a Doolittle plaintext JSON store to the
  official encrypted Eliza Vault. Existing entries are imported once and the
  legacy plaintext file is removed only after successful storage.
- Replaced Doolittle's parallel HTTP auth/CORS implementation with Eliza's
  native API security helpers, including DNS-rebinding protection and canonical
  terminal-token policy. Existing `DOOLITTLE_*` API settings remain boot-time
  compatibility aliases for `ELIZA_API_*`.
- **Local-first API**: the HTTP API binds to `127.0.0.1` by default. Non-loopback
  binds are secured by `ELIZA_API_TOKEN`; Eliza generates a temporary process
  token when none is configured. Previously the API bound to `0.0.0.0` with no
  authentication.

### Fixed / Reliability

- Packaged desktop runtimes now include the dynamically loaded SDK workspace
  helper and its Node stream dependency, with a packaging test that fails when
  a bundled runtime requirement is missing.
- `/mcp` · `/acp` no longer crash on malformed JSON; `/cron <bad-id>` no longer
  crashes the turn.
- Per-item failure isolation for deferred plugin hydration, the cron tick, and
  the gateway watchdog (one failure no longer aborts the rest).
- Turns are always finished on exception (no more runs stranded in "thinking").
- `AGENTS.md` is real guidance again (it had become a memory dump injected into
  the live prompt).

### Performance

- `SettingsService.get()` and `SOUL.md` reads are now mtime-cached on hot paths.

### Docs

- Added LICENSE (MIT), SECURITY, CONTRIBUTING; `/commands` no longer truncates
  the browse list; version docs corrected from alpha to beta.
- Added a documentation index, separated generated runtime truth from dated
  maintainer records, corrected workspace and Eliza ownership maps, and removed
  stale migration-era wording and checkout-specific verification claims.

[Unreleased]: https://github.com/SYMBaiEX/doolittle/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/SYMBaiEX/doolittle/releases/tag/v0.1.0
