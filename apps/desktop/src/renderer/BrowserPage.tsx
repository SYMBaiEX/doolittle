import {
  Button,
  type ContextAction,
  ContextActionMenu,
  ContextActionOverflowTrigger,
  ContextActionTriggerSlot,
  Input,
} from "@doolittle/ui";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Globe2,
  Link2,
  Monitor,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import {
  BROWSER_ACTION_CLASS,
  BROWSER_ACTIONS_CLASS,
  BROWSER_ADDRESS_CLASS,
  BROWSER_ADDRESS_INPUT_CLASS,
  BROWSER_CANVAS_CLASS,
  BROWSER_CANVAS_TOOLBAR_CLASS,
  BROWSER_COMPARE_SUMMARY_CLASS,
  BROWSER_EMBEDDED_PAGE_CLASS,
  BROWSER_FRAME_STAGE_CLASS,
  BROWSER_NAV_BUTTON_CLASS,
  BROWSER_PLACEHOLDER_CLASS,
  BROWSER_PREVIEW_WIDTH_CLASS,
  BROWSER_TOOLS_CLASS,
  BROWSER_WORKSPACE_CLASS,
} from "./browser/browser-layout";
import type { BrowserPreviewSize } from "./browser/browser-navigation";
import {
  BROWSER_ACTIONS,
  useBrowserWorkspace,
} from "./browser/useBrowserWorkspace";
import { BrowserResultPanel } from "./components/BrowserResultPanel";
import { OfflineRouteState } from "./components/OfflineRouteState";
import { UiIcon } from "./components/UiIcon";
import type { ComputerOrigin } from "./computer-origin";
import { copyContextText } from "./context-menu-clipboard";
import { Badge, Notice } from "./lib";

export { isLocalPreviewUrl } from "./browser/browser-navigation";

export function BrowserEmptyEvidence() {
  return (
    <p
      className="m-0 px-3.5 py-2.5 font-mono text-[length:var(--text-meta)] leading-[1.45] text-[var(--muted)]"
      data-browser-result-state="empty"
    >
      Evidence appears here after an inspect, capture, or analysis.
    </p>
  );
}

export function BrowserPage({
  active,
  evidenceAvailable,
  onSendToChat,
  botId,
  origin,
}: {
  active: boolean;
  evidenceAvailable: boolean;
  onSendToChat?: (text: string) => boolean | Promise<boolean>;
  botId?: string;
  origin?: ComputerOrigin;
}) {
  const browser = useBrowserWorkspace(active, evidenceAvailable, botId, origin);
  const {
    address,
    busy,
    canGoBack,
    canGoForward,
    clearResult,
    compare,
    compareUrl,
    currentUrl,
    embedded,
    error,
    errorField,
    fail,
    navigate,
    previewSize,
    previewStatus,
    reloadPreview,
    result,
    resultStatusMessage,
    runAction,
    setPreviewSize,
    travelHistory,
    updateAddress,
    updateCompareUrl,
  } = browser;
  const [previewFrameLoaded, setPreviewFrameLoaded] = useState(false);
  const [seenPreviewUrl, setSeenPreviewUrl] = useState(currentUrl);
  if (seenPreviewUrl !== currentUrl) {
    setSeenPreviewUrl(currentUrl);
    setPreviewFrameLoaded(false);
  }
  const previewLive =
    embedded && previewStatus === "ready" && previewFrameLoaded;
  const previewActions: ContextAction[] = [
    {
      id: "back",
      label: "Go back",
      disabled: !active || Boolean(busy) || !canGoBack,
      onSelect: () => travelHistory(-1),
    },
    {
      id: "forward",
      label: "Go forward",
      disabled: !active || Boolean(busy) || !canGoForward,
      onSelect: () => travelHistory(1),
    },
    {
      id: "reload",
      label: "Reload preview",
      disabled: !active || Boolean(busy) || !currentUrl,
      onSelect: reloadPreview,
    },
    {
      id: "copy-url",
      label: "Copy page URL",
      disabled: !currentUrl,
      onSelect: () => void copyContextText(currentUrl),
    },
    ...(["responsive", "desktop", "tablet", "mobile"] as const).map((size) => ({
      id: `size-${size}`,
      label:
        size === "responsive"
          ? "Fit preview"
          : `${size[0].toUpperCase()}${size.slice(1)} preview`,
      separatorBefore: size === "responsive",
      disabled: !active || Boolean(busy) || previewSize === size,
      onSelect: () => setPreviewSize(size),
    })),
    ...(evidenceAvailable
      ? BROWSER_ACTIONS.map((action, index) => ({
          id: action.id,
          label: action.label,
          separatorBefore: index === 0,
          disabled: !active || Boolean(busy),
          onSelect: () => void runAction(action.id),
        }))
      : []),
  ];

  if (!active) {
    return (
      <div className={BROWSER_EMBEDDED_PAGE_CLASS}>
        <OfflineRouteState>
          Browser preview and evidence capture are unavailable until the local
          runtime is ready.
        </OfflineRouteState>
      </div>
    );
  }

  return (
    <div className={BROWSER_EMBEDDED_PAGE_CLASS}>
      <div aria-live="polite" className="sr-only" role="status">
        {resultStatusMessage}
      </div>

      <ContextActionMenu
        items={previewActions}
        label="Browser navigation actions"
        scopeKey={`${botId ?? "lead"}:${currentUrl}`}
        trigger={<ContextActionOverflowTrigger title="Browser actions" />}
        triggerPlacement="slot"
      >
        <form
          className={BROWSER_ADDRESS_CLASS}
          onSubmit={(event) => {
            event.preventDefault();
            navigate();
          }}
        >
          <button
            aria-label="Go back"
            className={BROWSER_NAV_BUTTON_CLASS}
            disabled={!canGoBack}
            onClick={() => travelHistory(-1)}
            type="button"
          >
            <UiIcon icon={ArrowLeft} size="sm" />
          </button>
          {/* Forward and reload stay in the navigation context menu at
              minimum widths so the URL field keeps usable room. */}
          <button
            aria-label="Go forward"
            className={`${BROWSER_NAV_BUTTON_CLASS} max-[420px]:hidden`}
            disabled={!canGoForward}
            onClick={() => travelHistory(1)}
            type="button"
          >
            <UiIcon icon={ArrowRight} size="sm" />
          </button>
          <button
            aria-label="Reload preview"
            className={`${BROWSER_NAV_BUTTON_CLASS} max-[420px]:hidden`}
            disabled={!currentUrl}
            onClick={reloadPreview}
            type="button"
          >
            <UiIcon icon={RefreshCw} size="sm" />
          </button>
          <UiIcon
            className="text-[var(--accent)]"
            icon={embedded ? Monitor : Globe2}
            size="sm"
          />
          <Input
            aria-describedby={
              error && errorField === "address"
                ? "browser-url-error"
                : undefined
            }
            aria-invalid={errorField === "address" ? true : undefined}
            aria-label="Preview URL"
            className={BROWSER_ADDRESS_INPUT_CLASS}
            id="browser-address-input"
            onChange={(event) => updateAddress(event.target.value)}
            placeholder="http://127.0.0.1:3000"
            spellCheck={false}
            value={address}
          />
          <Button disabled={!active} size="sm" type="submit">
            Open
          </Button>
          <ContextActionTriggerSlot />
        </form>
      </ContextActionMenu>

      {error ? (
        <Notice tone="bad">
          <span id="browser-url-error">{error}</span>
        </Notice>
      ) : null}

      <div className={BROWSER_WORKSPACE_CLASS}>
        <ContextActionMenu
          items={previewActions}
          label="Browser preview actions"
          scopeKey={`${botId ?? "lead"}:${currentUrl}`}
          trigger={<ContextActionOverflowTrigger title="Browser actions" />}
          triggerPlacement="slot"
        >
          <section className={BROWSER_CANVAS_CLASS}>
            <div className={BROWSER_CANVAS_TOOLBAR_CLASS}>
              <span title={currentUrl || "No preview loaded"}>
                {currentUrl || "No preview loaded"}
              </span>
              <label>
                <span className="sr-only">Preview size</span>
                <select
                  aria-label="Preview size"
                  className="browser-preview-size min-h-[var(--control-height)] rounded-[var(--radius-xs)] border border-[var(--border-strong)] bg-[var(--surface-raised)] px-2 font-[var(--font-mono)] text-[length:var(--text-control)] text-[var(--text)] max-[760px]:min-h-11"
                  onChange={(event) =>
                    setPreviewSize(event.target.value as BrowserPreviewSize)
                  }
                  value={previewSize}
                >
                  <option value="responsive">Fit</option>
                  <option value="desktop">Desktop</option>
                  <option value="tablet">Tablet</option>
                  <option value="mobile">Mobile</option>
                </select>
              </label>
              <Badge
                tone={
                  embedded
                    ? previewStatus === "unreachable"
                      ? "bad"
                      : previewLive
                        ? "good"
                        : "neutral"
                    : "neutral"
                }
              >
                {embedded
                  ? previewStatus === "unreachable"
                    ? "Unreachable"
                    : previewStatus === "ready"
                      ? previewLive
                        ? "Live localhost"
                        : "Loading localhost"
                      : "Checking localhost"
                  : evidenceAvailable
                    ? "Capture mode"
                    : "Local preview"}
              </Badge>
              <ContextActionTriggerSlot />
            </div>
            {embedded && previewStatus === "unreachable" ? (
              <div
                className={BROWSER_PLACEHOLDER_CLASS}
                data-browser-preview-state="unreachable"
              >
                <span
                  aria-hidden="true"
                  className="grid size-8.5 place-items-center rounded-[var(--radius-xs)] border border-[color-mix(in_srgb,var(--bad)_27%,var(--border))] bg-[var(--bad-soft)] text-base text-[var(--bad)]"
                >
                  <UiIcon icon={TriangleAlert} size="md" />
                </span>
                <h2>Localhost isn’t reachable</h2>
                <p>
                  Nothing responded at {currentUrl}. Start your development
                  server or check the port, then try again.
                </p>
                <Button
                  onClick={reloadPreview}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  Retry preview
                </Button>
              </div>
            ) : embedded ? (
              <div
                className={`${BROWSER_FRAME_STAGE_CLASS} ${BROWSER_PREVIEW_WIDTH_CLASS[previewSize]}`}
                data-browser-preview-size={previewSize}
              >
                <iframe
                  key={currentUrl}
                  onLoad={() => setPreviewFrameLoaded(true)}
                  referrerPolicy="no-referrer"
                  sandbox="allow-forms allow-modals allow-pointer-lock allow-popups allow-same-origin allow-scripts"
                  src={currentUrl}
                  title="Local application preview"
                />
              </div>
            ) : (
              <div className={BROWSER_PLACEHOLDER_CLASS}>
                <span
                  aria-hidden="true"
                  className="grid size-8.5 place-items-center rounded-[var(--radius-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-base text-[var(--accent)]"
                >
                  <UiIcon icon={Link2} size="md" />
                </span>
                <h2>
                  {currentUrl
                    ? "External pages open as evidence"
                    : "Open a localhost app"}
                </h2>
                <p>
                  {currentUrl
                    ? "For safety, remote sites are inspected through Doolittle’s browser service instead of being embedded."
                    : "Start your development server, enter its local URL, and preview it inside the coding workspace."}
                </p>
                {currentUrl && evidenceAvailable ? (
                  <Button
                    disabled={!active || Boolean(busy)}
                    onClick={() => void runAction("capture")}
                    type="button"
                  >
                    {busy === "capture" ? "Capturing…" : "Capture page"}
                  </Button>
                ) : null}
              </div>
            )}
          </section>
        </ContextActionMenu>

        <aside className={BROWSER_TOOLS_CLASS}>
          <div className="flex items-start justify-between gap-3 border-[var(--border)] border-b p-3.5 [&_h2]:mt-1 [&_h2]:mb-0 [&_h2]:font-[var(--font-display)] [&_h2]:text-sm">
            <div>
              <span className="eyebrow">Evidence lab</span>
              <h2>Inspect this build</h2>
            </div>
            {result ? (
              <Button
                aria-label="Clear browser result"
                onClick={clearResult}
                size="sm"
                type="button"
                variant="ghost"
              >
                Clear
              </Button>
            ) : null}
          </div>

          {!evidenceAvailable ? (
            <p className="m-0 px-3.5 py-3 text-sm text-[var(--muted)]">
              You can preview localhost apps in this chat. Open Preview from the
              lead bot’s chat to inspect, capture, or compare pages.
            </p>
          ) : (
            <>
              <div className={BROWSER_ACTIONS_CLASS}>
                {BROWSER_ACTIONS.map((action) => (
                  <button
                    aria-label={`${action.label}: ${action.detail}`}
                    className={`${BROWSER_ACTION_CLASS} ${
                      action.id === "analyze"
                        ? "col-span-full border-[var(--accent-border)] bg-[color-mix(in_srgb,var(--accent)_6%,var(--surface-soft))]"
                        : ""
                    }`}
                    data-browser-action={action.id}
                    disabled={!active || Boolean(busy)}
                    key={action.id}
                    onClick={() => void runAction(action.id)}
                    title={action.detail}
                    type="button"
                  >
                    <span>{action.label}</span>
                    <i>
                      {busy === action.id ? (
                        "…"
                      ) : (
                        <UiIcon icon={ArrowUpRight} size="xs" />
                      )}
                    </i>
                  </button>
                ))}
              </div>

              <details className="group border-[var(--border)] border-b">
                <summary className={BROWSER_COMPARE_SUMMARY_CLASS}>
                  <span>Compare versions</span>
                  <small>Optional</small>
                </summary>
                <div className="grid gap-2 px-3.5 pb-3.5">
                  <label
                    htmlFor="browser-compare-url"
                    className="grid gap-1.25 font-[var(--font-mono)] text-[length:var(--text-control)] text-[var(--muted)]"
                  >
                    Compare with
                    <Input
                      id="browser-compare-url"
                      aria-describedby={
                        error && errorField === "compare"
                          ? "browser-url-error"
                          : undefined
                      }
                      aria-invalid={errorField === "compare" ? true : undefined}
                      className="font-[var(--font-mono)]"
                      onChange={(event) => updateCompareUrl(event.target.value)}
                      placeholder="https://staging.example.com"
                      spellCheck={false}
                      value={compareUrl}
                    />
                  </label>
                  <div className="flex gap-1.5">
                    <Button
                      disabled={!active || Boolean(busy) || !compareUrl.trim()}
                      onClick={() => void compare(false)}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {busy === "compare" ? "Comparing…" : "Compare"}
                    </Button>
                    <Button
                      disabled={!active || Boolean(busy) || !compareUrl.trim()}
                      onClick={() => void compare(true)}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {busy === "compare-analyze" ? "Analyzing…" : "AI review"}
                    </Button>
                  </div>
                </div>
              </details>

              {result ? (
                <BrowserResultPanel
                  key={result.id}
                  onError={(message) => fail(message)}
                  onSendToChat={onSendToChat}
                  result={result}
                />
              ) : (
                <BrowserEmptyEvidence />
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
