# Round-41 non-chat surface audit — capture-verified defect inventory

Audit target: all non-chat desktop surfaces of the Doolittle Electron client.
Method: offline-bootstrapped dev instance (`DOOLITTLE_OFFLINE_BOOTSTRAP=true`), seeded runtime state
(imported sessions incl. a 121-message scrollback and a markdown gauntlet, 4 cron automations +
run history, 6 execution approvals in mixed states, 5 review comments scoped to the fixture repo,
2 media assets, audit log lines, git fixture workspace with staged/untracked changes), then a
raw-CDP capture matrix of **31 surfaces × dark/light × 1440px/800px = 124 screenshots per pass,
two passes (baseline empty-state and seeded-state), 248 captures total**, each with automated
diagnostics (horizontal overflow, overflow offenders, unlabeled controls, unnamed buttons, clipped
text, console errors). Visual review of key captures plus in-renderer DOM/ARIA measurements and
source verification. Evidence: `swf-pr-assets` branch, `round41/` directory.

Surface coverage: dashboard, sessions, media, code, browser (Preview & evidence), orchestration
(Queue/Runs/Review/Automations/Agents/Plans/Gateway tabs), activity, analytics, and every settings
section (general/appearance, interfaces, desktop, execution, advanced, models, connections, keys,
tools, skills, plugins, memory, profiles, registry, runtime, logs, compatibility, setup, about/docs).

## Automated matrix results (both passes, all 248 captures)

- **Zero horizontal overflow** at 1440px and 800px in dark and light on every surface.
- **Zero unlabeled controls / unnamed icon buttons** detected by the static DOM pass.
- **Zero renderer console errors** during capture.
- The only automated flags were text-clip detections (see D7, D8) and expected `sr-only` announcements.

## Confirmed defects

### D1 — Operations tablists are unreachable and inoperable by keyboard (systemic, severe)

Every `PanelTabList` renders `role="tab"` buttons where **all** tabs — including the selected one —
carry `tabindex="-1"`. The scrollport (`role="tablist"`) itself is the only focusable element
(`tabindex="0"`), and focusing it lands on the scrollport, not a tab. Verified empirically in the
live renderer on `#/orchestration`: after `tablist.focus()`, `document.activeElement` remains the
scrollport; dispatching `ArrowRight` changes neither focus nor selection (`aria-selected` stays on
"Queue"). Keyboard users therefore cannot reach or switch Queue/Runs/Review/Automations/Agents/Plans/Gateway
at all — the entire operations layer is mouse-only. The `overflowControls` focus-redirect in
`apps/desktop/src/renderer/components/PanelTabs.tsx:166-172` does not fire or does not stick in practice.

- Root area: `packages/ui/src/panel-tab-list.tsx:30-56` (Radix `Tabs` composed with
  `activationMode="manual"` + `asChild`; roving tabindex never gives the selected tab `tabindex="0"`).
- Affected consumers (all tabbed surfaces): `apps/desktop/src/renderer/OrchestrationPage.tsx:589`,
  `apps/desktop/src/renderer/session-workspace/SessionWorkspace.tsx:934`,
  `apps/desktop/src/renderer/components/CatalogBrowser.tsx:101`,
  `apps/desktop/src/renderer/components/InteractiveTerminalHeader.tsx:121`,
  `apps/desktop/src/renderer/review/ReviewQueue.tsx:92`,
  `packages/ui/src/settings.tsx:247` (settings section tabs — Preferences/Interfaces etc.).
- Evidence: `round41/seeded-orchestration-1440-dark.png`, live DOM measurement (all triggers
  `tabindex="-1"`, scrollport `tabindex="0"`).
- Suggested cluster for factory: one fix in `PanelTabList` repairs every surface; add a keyboard
  test that Tabs into a tablist and arrow-keys across it.

### D2 — Unsent draft conversation is persisted, listed with a raw ID title, and spams main-process errors (severe)

A fresh, never-typed "New conversation" (0 messages) is persisted and appears in the Sessions/history
list titled by its raw internal id (`desktop:97bbdbd3-68ca-4…`). During ordinary navigation the main
process repeatedly throws `Error occurred in handler for 'agent:request': Error: Conversation is not
present in the lead runtime.` — once per runtime lookup against the ownerless draft
(`apps/desktop/src/main/bot-session-routing.ts:83` `ensureConversationOwner`; throw originates in the
lead-runtime registry). So the empty draft is both user-visible debris in history and a source of
recurring backend error noise on any surface that resolves conversation scope (dashboard, orchestration,
review).

- Evidence: `round41/seeded-sessions-1440-dark.png` (last list row "New conversation / desktop:97bb…"),
  dev-instance main log (repeated handler errors at startup and on route changes).
- Factory angles: don't persist/list zero-message drafts; or make `ensureConversationOwner` treat
  unsent drafts as a normal empty state instead of throwing through the IPC handler.

### D3 — Context-action menus have no keyboard invocation path and most surfaces ship no visible overflow trigger (systemic AT/keyboard, severe)

`ContextActionMenu` opens only on a pointer `contextmenu` event or the `ContextMenu`/`Shift+F10` keys
(`packages/ui/src/context-action-menu.tsx:144-163`). On macOS there is no ContextMenu key and Shift+F10
is not a platform convention, so keyboard-only users have no way to open these menus at all. Worse,
**17+ non-chat surfaces never pass the optional visible `trigger` overflow button**, so the actions
(rename, delete, export, pin, etc.) are undiscoverable for sighted pointer users who don't think to
right-click, and completely unreachable by keyboard. Verified by usage inventory — no-trigger consumers include:
`apps/desktop/src/renderer/BrowserPage.tsx`, `automations/AutomationWorkspace.tsx`,
`review/ReviewQueue.tsx`, `review/ReviewDetail.tsx`, `review/ReviewCommentsPanel.tsx`,
`sessions/SessionsPage.tsx`, `media/MediaLibraryTab.tsx`, `memory/ProjectKnowledgePanel.tsx`,
`orchestration/PlanPanel.tsx`, `bots/TeamManagementPanel.tsx`, `components/CatalogBrowser.tsx`,
`components/CompactCatalogList.tsx`, `components/WorkspaceFileTree.tsx`, `components/BrowserResultPanel.tsx`,
`components/ArtifactViewer.tsx`, `connections/AccountPoolPanel.tsx`, `connections/AccountPoolDirectory.tsx`,
`coding-workspace/CodingWorkspaceExplorer.tsx`, `packages/ui/src/settings.tsx`.
(Consumers that do pass a trigger — `SessionListPanel`, `SessionDetail`, `OpenEditorTabs`,
`CodingWorkspaceHeader/Editor`, `OrchestrationRunsPanel`, `TaskQueueDetail`, `ProviderConnectionRow`,
`ChatHistorySidebar` — are only keyboard-reachable through that visible button, not through the menu keys.)

- Suggested cluster: a visible overflow trigger as the default composition + a documented keyboard
  invocation (e.g. standard menu-button pattern) in `ContextActionMenu` itself, fixing all surfaces at once.

### D4 — "Preview & evidence" route renders the Code workspace header and empty state (visual/wayfinding)

On `#/code/preview` the top chrome reads "Preview & evidence" but the visible page header is
"Code — Inspect files, changes, and workspace operations" and the empty state is the coding-workspace
CTA "Start a project conversation / Choose a project folder" — the preview surface has no identity or
guidance of its own when no workspace is confirmed. Verified live: the only non-`aria-hidden` headings
on the route are `Code` / `Start a project conversation` (`data-view="browser"`).
Source: `apps/desktop/src/renderer/CodingWorkspacePage.tsx:880` (PageHeader) and `:896` (empty state),
which the preview route falls through when `!hasWorkspace`.

- Evidence: `round41/seeded-browser-1440-dark.png`, `round41/baseline-browser-*`.
- Classification: real copy/wayfinding defect, low severity, good first factory fix.

### D5 — Orchestration queue loading state is slow and opaque (perf/UX polish)

Seconds after navigation the Queue tab still shows "Loading 2/3 required · 1/1 optional" with no
skeleton, no per-source breakdown, and no error surface — in a fully local, offline-bootstrapped runtime
where all data is on disk. It does eventually resolve, but capture-time evidence shows it persisting
well beyond first paint of every other surface. Likely aggravated by D2's ownerless-draft lookup errors.
No timeout or failure copy exists if a source never resolves.

- Evidence: `round41/seeded-orchestration-1440-dark.png`.
- Classification: polish/perf; consider per-source staleness + error states in the loading banner.

### D6 — Media library defaults to an empty "This chat" scope outside chat context (UX copy/scope)

`#/media` opened from global navigation shows "0 ASSETS — No assets in this chat" even though seeded
assets exist under the "All agent assets" tab. There is no active chat in this context, so the default
tab is guaranteed-empty and the header count reads as data loss. Minor, but confusing.

- Evidence: `round41/seeded-media-1440-dark.png`.

### D7 — Truncated sidebar project/conversation titles have no full-text fallback (minor AT/polish)

`.chat-history-disclosure-title` (`apps/desktop/src/renderer/app-shell/ChatHistorySidebar.tsx:252`)
clips with ellipsis at all widths (automated clip detection fired on every one of the 124 seeded
captures) and exposes no `title` attribute or other full-text mechanism — sibling rows do use `title=`
(lines 551/565), so this is an inconsistency rather than a pattern. Same class of issue at 800px:
clipped `small`/`strong` text in dashboard recent-conversations, sessions transcript header, and review
approval reasons (see `seeded-dashboard-800-*`, `seeded-sessions-800-*`, `seeded-review-800-*`).

### D8 — Settings toggle labeling is visually distant (minor polish)

In Settings → General, the "Keep running in the background" toggle renders its state text ("Off")
far right of the control row; the control-to-label association is visually weak at 1440px. Verify
with a pointer/AT pass before prioritizing; cosmetic.

- Evidence: `round41/seeded-settings-1440-dark.png`.

## Honest negatives (verified as design constraints, recorded so factory rounds don't chase them)

- **H1 — Review surface gated on confirmed chat+workspace origin.** `ReviewPage.tsx:843` shows
  "Repository review is unavailable until this project has a confirmed chat and workspace origin."
  Even with the workspace cwd set to the fixture repo and 5 review comments present in
  `review-records.json` for the exact `repo@branch@head` scope, the Review tab shows "Open notes 0"
  and no evidence, because no *chat* ever confirmed the workspace in this profile. This is presumably
  intentional provenance gating, but it means review comments are invisible everywhere outside a
  chat workbench — flag to product, not a factory defect.
  Note for future seeding: the runtime review scope uses the **abbreviated** 7-char head
  (`cb88cb8`), not the full SHA — full-SHA-scoped records silently never match.
- **H2 — Code/browser workspaces empty without a confirmed project folder** — correct behavior.
- **H3 — Gateway "0/13 adapters ready"** offline — correct behavior; adapters need network accounts.
- **H4 — Agents "No agents yet"** without delegated workers — correct empty state.

## Verified non-defects (checked and cleared — do not re-report)

- **V1 — Meta/empty-state text contrast passes.** `dl-meta` at 12px measures rgb(160,152,143) on
  rgb(11,11,10) in dark = **6.92:1**, rgb(95,85,77) on rgb(238,234,228) in light = **6.06:1** — both
  exceed WCAG AA 4.5:1 despite the visually soft look.
- **V2 — Inactive routes stay mounted but are correctly `aria-hidden`** (measured: chat/sessions
  headings present in DOM on the browser route, all inside `aria-hidden` subtrees; only the active
  route's headings are exposed). No duplicate-landmark exposure.
- **V3 — Analytics bar chart is AT-reasonable**: each bar exposes "N messages on YYYY-MM-DD" via
  sr-only text and the region is labeled (`AnalyticsPage.tsx:169-197`). Visual scaling is correct
  proportionally; with one dominant day the other bars render as slivers — cosmetic only.
- **V4 — Zero horizontal overflow everywhere**, including 800px narrow passes, both themes.
- **V5 — Zero unlabeled controls** detected across all 248 captures (icon rails and toolbar buttons
  carry aria-labels).
- **V6 — Page-level sr-only announcements** ("Home opened", "Work opened", …) exist on every route.

## Coverage gaps / limitations (for rounds 42+)

- No interactive modal/keyboard-trap dynamic testing — `useModalFocusBoundary` is used by ~12 dialogs
  (ProjectEditor, ProjectManager, ChatTerminalPanel, command palette, PromptLibrary, TeamManagementPanel,
  NewChatChooser, BotCreationDialog, RouteControlDialog, KnowledgePromotionDialog, ReviewCommentsPanel
  delete confirm); static review only. Note its focusable-element selector
  (`packages/ui/src/use-modal-focus-boundary.ts`) does not filter `display:none`/visibility-hidden
  elements, only the `hidden` attribute and `:disabled` — worth a focused test round.
- Surfaces requiring a confirmed chat+workspace origin (Review evidence, coding workspace file tree,
  editor tabs, terminal) were captured only in their empty/gated states; seeding a fully confirmed
  workspace chat requires driving the actual chat-confirm flow, deferred.
- Media assets exist but thumbnails were not verified inside a chat-scoped session.
- Cron/automation deep states (webhook internals, run-history expansion) captured collapsed only.

## Ranked clusters for factory rounds 42–50

| Rank | Cluster | Items | Why first |
|---|---|---|---|
| 1 | Tablist keyboard reachability — one fix in `PanelTabList`/`PanelTabs` + regression test | D1 | Systemic; every tabbed surface is mouse-only today |
| 2 | Context-action-menu keyboard/visible access — default overflow trigger + menu-button keys in `ContextActionMenu` | D3 | Systemic; 17+ surfaces hide all row actions from keyboard users |
| 3 | Draft-conversation lifecycle — don't persist/list empty drafts; stop IPC error spam | D2 | User-visible debris + backend error noise on many surfaces |
| 4 | Preview surface identity — own header/empty state for `#/code/preview` | D4 | Cheap, isolated, high wayfinding value |
| 5 | Orchestration loading honesty — per-source states, timeout/error copy | D5 | First impression of the operations layer |
| 6 | Truncation fallback sweep — `title`/tooltip for clipped titles incl. sidebar + narrow-width cards | D7 | Small, repeatable pattern fix |
| 7 | Media default scope copy | D6 | Trivial copy/UX fix |
| 8 | Settings toggle association | D8 | Cosmetic |

## Reproduction environment (for factory rounds)

- Dev instance: `DOOLITTLE_OFFLINE_BOOTSTRAP=true DOOLITTLE_DEV_PORT=5174 DOOLITTLE_DESKTOP_CWD=/tmp/visual-audit-fixture nub run desktop:dev -- --remote-debugging-port=9223 --user-data-dir=/tmp/r41-desktop-dev-profile`
- Seed scripts (repo root, uncommitted): `round41-seed-remainder-tmp.mjs` (+ `scripts/seed-visual-audit.mjs`)
- Capture: `node round41-audit-capture-tmp.mjs --state=<label>` → `/tmp/r41-captures/round41` with per-shot diagnostics manifest.
- CDP eval helper: `round41-cdp-eval-tmp.mjs "<js expression>"`.
