import { ContextActionMenu, ContextActionOverflowTrigger } from "@doolittle/ui";
import { useVisibleInterval } from "@doolittle/ui/environment";
import {
  CircleCheck,
  ExternalLink,
  GitCompareArrows,
  Inbox,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import { type KeyboardEvent, type RefObject, useEffect, useState } from "react";
import {
  APPROVAL_WAIT_REFRESH_MS,
  type ApprovalWaitSnapshot,
  approvalWaitSnapshot,
} from "../approval-waiting";
import { UiIcon } from "../components/UiIcon";
import { WorkbenchEmpty } from "../components/workbench/Workbench";
import { copyContextText } from "../context-menu-clipboard";
import { Badge, displayTimestamp } from "../lib";
import {
  REVIEW_LIST_BUTTON_CLASS,
  REVIEW_LIST_BUTTON_SELECTED_CLASS,
  REVIEW_LIST_CLASS,
  REVIEW_LIST_COPY_CLASS,
  REVIEW_RAIL_CLASS,
  REVIEW_SEARCH_CLASS,
  REVIEW_TAB_CLASS,
  REVIEW_TAB_SELECTED_CLASS,
  REVIEW_TABS_CLASS,
  reviewKindMarkClass,
} from "./layout";
import {
  REVIEW_FILTERS,
  type ReviewFilter,
  type ReviewItem,
  statusTone,
} from "./models";

export interface ReviewQueueProps {
  contextScope?: string;
  filter: ReviewFilter;
  query: string;
  searchRef: RefObject<HTMLInputElement | null>;
  items: ReviewItem[];
  visibleItems: ReviewItem[];
  platform: string;
  selectedId: string;
  onFilterChange: (filter: ReviewFilter) => void;
  onQueryChange: (query: string) => void;
  onSelect: (id: string) => void;
}

function ReviewItemTimestamp({
  timestamp,
  wait,
}: {
  timestamp: string;
  wait?: ApprovalWaitSnapshot;
}) {
  return (
    <time
      data-wait-tone={wait?.tone}
      dateTime={timestamp}
      title={wait ? `Requested ${displayTimestamp(timestamp)}` : undefined}
    >
      {wait ? wait.waitingText : displayTimestamp(timestamp)}
    </time>
  );
}

export function ReviewQueue({
  contextScope,
  filter,
  query,
  searchRef,
  items,
  visibleItems,
  platform,
  selectedId,
  onFilterChange,
  onQueryChange,
  onSelect,
}: ReviewQueueProps) {
  const selectFilterAt = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const next = REVIEW_FILTERS[index];
    if (!next) return;
    const tablist = event.currentTarget.parentElement;
    onFilterChange(next.id);
    // Filter selection keeps these keyed tabs mounted. Move focus as part of
    // this keyboard event instead of depending on a later animation frame.
    tablist
      ?.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
      [index]?.focus();
  };
  const pendingApprovalIdsKey = visibleItems
    .filter((item) => item.kind === "approvals" && item.status === "pending")
    .map((item) => item.id)
    .join("\n");
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (pendingApprovalIdsKey) setNowMs(Date.now());
  }, [pendingApprovalIdsKey]);
  useVisibleInterval(
    () => setNowMs(Date.now()),
    APPROVAL_WAIT_REFRESH_MS,
    Boolean(pendingApprovalIdsKey),
  );
  const approvalWaits = new Map(
    visibleItems.flatMap((item) => {
      if (item.kind !== "approvals" || item.status !== "pending") return [];
      const wait = approvalWaitSnapshot(
        item.raw.createdAt,
        item.raw.expiresAt,
        nowMs,
      );
      return wait ? [[item.id, wait] as const] : [];
    }),
  );

  return (
    <aside
      aria-label="Review queue"
      className={REVIEW_RAIL_CLASS}
      data-review="queue"
    >
      <div
        aria-label="Review filters"
        className={REVIEW_TABS_CLASS}
        role="tablist"
      >
        {REVIEW_FILTERS.map(({ id, label }, index) => (
          <button
            aria-controls="review-filter-panel"
            aria-selected={filter === id}
            className={`${REVIEW_TAB_CLASS} ${
              filter === id ? REVIEW_TAB_SELECTED_CLASS : ""
            }`}
            id={`review-filter-${id}`}
            key={id}
            onClick={() => onFilterChange(id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                event.preventDefault();
                selectFilterAt(event, (index + 1) % REVIEW_FILTERS.length);
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                event.preventDefault();
                selectFilterAt(
                  event,
                  (index - 1 + REVIEW_FILTERS.length) % REVIEW_FILTERS.length,
                );
              } else if (event.key === "Home") {
                event.preventDefault();
                selectFilterAt(event, 0);
              } else if (event.key === "End") {
                event.preventDefault();
                selectFilterAt(event, REVIEW_FILTERS.length - 1);
              }
            }}
            role="tab"
            tabIndex={filter === id ? 0 : -1}
            type="button"
          >
            {label}
            <span>
              {id === "all"
                ? items.length
                : items.filter((item) => item.kind === id).length}
            </span>
          </button>
        ))}
      </div>
      <search className={REVIEW_SEARCH_CLASS}>
        <UiIcon icon={Search} size="sm" />
        <input
          aria-label="Search review queue"
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search review"
          ref={searchRef}
          type="search"
          value={query}
        />
        {query ? (
          <button
            aria-label="Clear review search"
            onClick={() => {
              searchRef.current?.focus();
              onQueryChange("");
            }}
            type="button"
          >
            <UiIcon icon={X} size="xs" />
          </button>
        ) : (
          <kbd>{platform === "darwin" ? "⌘F" : "Ctrl F"}</kbd>
        )}
      </search>
      <div
        aria-labelledby={`review-filter-${filter}`}
        className={REVIEW_LIST_CLASS}
        id="review-filter-panel"
        role="tabpanel"
      >
        {visibleItems.length === 0 ? (
          <WorkbenchEmpty
            title={items.length > 0 ? "No matching work" : "Queue is empty"}
            icon={items.length > 0 ? Search : Inbox}
          >
            {items.length > 0
              ? "Change the filter or search to see other review items."
              : "New decisions, checks, and file changes will appear here."}
          </WorkbenchEmpty>
        ) : (
          visibleItems.map((item) => (
            <ContextActionMenu
              key={item.id}
              className="dl-context-action-menu-row"
              label={`Review item actions for ${item.title}`}
              scopeKey={JSON.stringify([contextScope ?? "", item.id])}
              trigger={
                <ContextActionOverflowTrigger
                  density="compact"
                  title={`Review item actions for ${item.title}`}
                />
              }
              items={[
                {
                  id: "open",
                  label: "Open review item",
                  onSelect: () => onSelect(item.id),
                },
                {
                  id: "copy-title",
                  label: "Copy review title",
                  onSelect: () => void copyContextText(item.title),
                },
                {
                  id: "copy-summary",
                  label: "Copy review summary",
                  onSelect: () =>
                    void copyContextText(
                      `${item.title}\n${item.description}\nStatus: ${item.status}`,
                    ),
                },
                {
                  id: "copy-path",
                  label: "Copy file path",
                  disabled: !item.path,
                  onSelect: () => {
                    if (item.path) void copyContextText(item.path);
                  },
                },
              ]}
            >
              <button
                aria-current={selectedId === item.id}
                className={`review-queue-row ${REVIEW_LIST_BUTTON_CLASS} ${
                  selectedId === item.id
                    ? REVIEW_LIST_BUTTON_SELECTED_CLASS
                    : ""
                } ${approvalWaits.get(item.id)?.tone === "stale" ? "review-queue-row--stale-approval" : ""}`}
                onClick={() => onSelect(item.id)}
                type="button"
              >
                <span
                  className={reviewKindMarkClass(
                    item.kind,
                    item.kind === "ci" ? statusTone(item.status) : "",
                  )}
                >
                  <UiIcon
                    icon={
                      item.kind === "approvals"
                        ? TriangleAlert
                        : item.kind === "ci"
                          ? CircleCheck
                          : item.kind === "changes"
                            ? GitCompareArrows
                            : ExternalLink
                    }
                    size="sm"
                  />
                </span>
                <span className={REVIEW_LIST_COPY_CLASS}>
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                  {item.timestamp ? (
                    <ReviewItemTimestamp
                      timestamp={item.timestamp}
                      wait={approvalWaits.get(item.id)}
                    />
                  ) : null}
                </span>
                <Badge tone={statusTone(item.status)}>{item.status}</Badge>
              </button>
            </ContextActionMenu>
          ))
        )}
      </div>
    </aside>
  );
}
