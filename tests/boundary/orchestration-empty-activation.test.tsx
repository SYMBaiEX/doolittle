// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  RESOURCE_STATUS_SLOW_MS,
  ResourceStatusBar,
} from "../../apps/desktop/src/renderer/components/ResourceStatusBar";
import { PlanPanel } from "../../apps/desktop/src/renderer/orchestration/PlanPanel";
import { TaskQueuePanel } from "../../apps/desktop/src/renderer/orchestration/TaskQueuePanel";

const reactEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const noop = () => {};
let previousActEnvironment: boolean | undefined;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  previousActEnvironment = reactEnvironment.IS_REACT_ACT_ENVIRONMENT;
  reactEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  reactEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

function taskQueueProps() {
  return {
    active: true,
    projectScope: "all",
    effectiveOverview: {},
    tasksResource: { loading: false, error: "", reload: noop },
    tasks: [],
    busyKeys: {},
    selectedTaskNote: "",
    showChildCreate: false,
    childTitle: "",
    childObjective: "",
    childWorkspaceRoot: "",
    worktrees: [],
    confirmedAction: null,
    onSelectTask: noop,
    onRunTaskAction: noop,
    onRunBulkTaskAction: async () => {},
    onRequestDestructiveAction: noop,
    onCloseConfirmation: noop,
    onToggleChildCreate: noop,
    onChildTitleChange: noop,
    onChildObjectiveChange: noop,
    onChildWorkspaceRootChange: noop,
    onSubmitSpawn: noop,
    onTaskNoteChange: noop,
    onSubmitNote: noop,
  } as const;
}

it("offers task creation from the empty queue only when honestly available", () => {
  const onCreateTask = vi.fn();
  act(() =>
    root.render(
      <TaskQueuePanel {...taskQueueProps()} onCreateTask={onCreateTask} />,
    ),
  );
  const action = container.querySelector<HTMLButtonElement>(
    ".workbench-empty__actions button",
  );
  expect(container.textContent).toContain("No tasks yet");
  expect(action?.textContent).toContain("New task");
  act(() => action?.click());
  expect(onCreateTask).toHaveBeenCalledOnce();
});

it("stays factual when task creation is unavailable", () => {
  act(() => root.render(<TaskQueuePanel {...taskQueueProps()} />));
  expect(container.textContent).toContain("No tasks yet");
  expect(container.querySelector(".workbench-empty__actions")).toBeNull();
});

function planPanelProps() {
  return {
    active: true,
    plansResource: { loading: false, error: "", reload: noop },
    plans: [],
    planCanSteer: false,
    planMetaLines: [],
    busyKeys: {},
    planSteerInstruction: "",
    onSelectPlan: noop,
    onApprovePlan: noop,
    onSteerPlan: noop,
    onPlanSteerInstructionChange: noop,
  } as const;
}

it("offers plan creation from the empty plans state when available", () => {
  const onCreatePlan = vi.fn();
  act(() =>
    root.render(
      <PlanPanel {...planPanelProps()} onCreatePlan={onCreatePlan} />,
    ),
  );
  const action = container.querySelector<HTMLButtonElement>(
    ".workbench-empty__actions button",
  );
  expect(container.textContent).toContain("No plans yet");
  expect(action?.textContent).toContain("New plan");
  act(() => action?.click());
  expect(onCreatePlan).toHaveBeenCalledOnce();
});

it("keeps the empty plans state factual when creation is unavailable", () => {
  act(() => root.render(<PlanPanel {...planPanelProps()} />));
  expect(container.textContent).toContain("No plans yet");
  expect(container.querySelector(".workbench-empty__actions")).toBeNull();
});

it("names waiting and failed orchestration resources behind the aggregate status", () => {
  const retryPlans = vi.fn();
  act(() =>
    root.render(
      <ResourceStatusBar
        resources={[
          {
            label: "orchestration overview",
            resource: {
              data: { overview: {} },
              error: "",
              loading: false,
              reload: noop,
              status: "ready",
            },
          },
          {
            label: "plans",
            resource: {
              data: null,
              error: "runtime registry missing",
              loading: false,
              reload: retryPlans,
              status: "error",
            },
          },
          {
            label: "task queue",
            resource: {
              data: null,
              error: "",
              loading: true,
              reload: noop,
              status: "loading",
            },
          },
          {
            label: "account pool",
            required: false,
            resource: {
              data: null,
              error: "",
              loading: true,
              reload: noop,
              status: "loading",
            },
          },
        ]}
      />,
    ),
  );

  expect(container.textContent).toContain("Waiting on task queue");
  expect(container.textContent).toContain("Waiting on account pool (optional)");
  expect(container.textContent).toContain(
    "plans failed: runtime registry missing",
  );
  const retry = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Retry failed",
  );
  act(() => retry?.click());
  expect(retryPlans).toHaveBeenCalledOnce();
});

it("explains when orchestration resources take longer than expected", () => {
  vi.useFakeTimers();
  try {
    act(() =>
      root.render(
        <ResourceStatusBar
          resources={[
            {
              label: "task queue",
              resource: {
                data: null,
                error: "",
                loading: true,
                reload: noop,
                status: "loading",
              },
            },
          ]}
        />,
      ),
    );
    expect(container.textContent).not.toContain("Taking longer than expected");

    act(() => {
      vi.advanceTimersByTime(RESOURCE_STATUS_SLOW_MS);
    });

    expect(container.textContent).toContain("Taking longer than expected");
    expect(container.textContent).toContain(
      "Missing content appears automatically when responses arrive",
    );
  } finally {
    vi.useRealTimers();
  }
});
