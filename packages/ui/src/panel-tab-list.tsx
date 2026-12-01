import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useRef,
} from "react";

interface PanelTab<T> {
  id: T;
  label: ReactNode;
  buttonId: string;
  panelId: string;
  title?: string;
}

const listBaseClass =
  "inline-flex h-10 items-center justify-center rounded-sm bg-bg-accent p-1 text-muted";
const triggerBaseClass =
  "inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-bg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-bg data-[state=active]:text-txt data-";

function horizontalDirection(event: KeyboardEvent<HTMLDivElement>) {
  const direction = event.currentTarget.ownerDocument.documentElement.dir;
  return direction === "rtl" ? -1 : 1;
}

/**
 * Operations tabs use manual activation: arrows only move focus, while click,
 * Enter or Space select the focused tab through native button activation.
 * The roving tab stop stays on the selected tab so re-entering the list always
 * lands on the tab whose panel is visible.
 */
export function PanelTabList<T extends string>({
  items,
  selected,
  onSelect,
  label,
  className,
  tabClassName = "",
  wrapTab,
}: {
  items: readonly PanelTab<T>[];
  selected: T;
  onSelect: (id: T) => void;
  label: string;
  className: string;
  tabClassName?: string;
  wrapTab?: (item: PanelTab<T>, trigger: ReactElement) => ReactElement;
}) {
  const tabRefs = useRef(new Map<T, HTMLButtonElement>());
  const tabStop = items.some((item) => item.id === selected)
    ? selected
    : items[0]?.id;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tab = target.closest<HTMLElement>('[role="tab"]');
    if (!tab || !event.currentTarget.contains(tab)) return;
    const index = items.findIndex((item) => item.buttonId === tab.id);
    if (index < 0 || items.length === 0) return;

    const direction = horizontalDirection(event);
    const last = items.length - 1;
    const nextIndex =
      event.key === "ArrowRight"
        ? (index + direction + items.length) % items.length
        : event.key === "ArrowLeft"
          ? (index - direction + items.length) % items.length
          : event.key === "Home" || event.key === "PageUp"
            ? 0
            : event.key === "End" || event.key === "PageDown"
              ? last
              : undefined;
    if (nextIndex === undefined || nextIndex === index) return;
    event.preventDefault();
    const next = items[nextIndex];
    if (next) tabRefs.current.get(next.id)?.focus();
  }

  return (
    <div
      aria-label={label}
      aria-orientation="horizontal"
      className={`${listBaseClass} h-auto justify-start rounded-none bg-transparent ${className}`}
      data-orientation="horizontal"
      onKeyDown={onKeyDown}
      role="tablist"
    >
      {items.map((item) => {
        const isSelected = item.id === selected;
        const trigger = (
          <button
            aria-controls={item.panelId}
            aria-selected={isSelected}
            className={`${triggerBaseClass} focus-visible:ring-0 focus-visible:ring-offset-0 data-[state=active]:bg-transparent data-[state=active]:text-inherit ${tabClassName}`}
            data-state={isSelected ? "active" : "inactive"}
            id={item.buttonId}
            key={item.id}
            onClick={(event) => {
              if (item.id !== selected && !event.ctrlKey) onSelect(item.id);
            }}
            ref={(node) => {
              if (node) tabRefs.current.set(item.id, node);
              else tabRefs.current.delete(item.id);
            }}
            role="tab"
            tabIndex={item.id === tabStop ? 0 : -1}
            title={item.title}
            type="button"
          >
            {item.label}
          </button>
        );
        return wrapTab ? wrapTab(item, trigger) : trigger;
      })}
    </div>
  );
}
