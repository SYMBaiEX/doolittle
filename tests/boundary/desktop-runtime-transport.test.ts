import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { createWorkerHostBridge } from "../../apps/desktop/src/main/bot-process/host-bridge";
import type { BotProcessRegistry } from "../../apps/desktop/src/main/bot-process-registry";
import { createDesktopQuitHandler } from "../../apps/desktop/src/main/desktop-quit";
import { EngineBotBackend } from "../../apps/desktop/src/main/engine-bot-backend";
import type { EngineClient } from "../../apps/desktop/src/main/engine-client";
import { DesktopExecutionAdmission } from "../../apps/desktop/src/main/execution-admission";
import { followChatEventStream } from "../../apps/desktop/src/main/ipc/chat-event-stream";

it("uses the isolate's private token to stop work without granting lead inventory access", async () => {
  const engine = {
    startBot: vi.fn<EngineClient["startBot"]>().mockResolvedValue({
      url: "http://127.0.0.1:9001",
      agentId: "agent",
      botId: "worker",
      name: "Worker",
    }),
    stopBot: vi.fn<EngineClient["stopBot"]>().mockResolvedValue(),
  };
  const fetchRuntime = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({ stopped: false }));
  const runtime = new EngineBotBackend(
    process.cwd(),
    process.cwd(),
    process.cwd(),
    fetchRuntime,
    {
      expectedBotId: "worker",
      expectedAgentId: "agent",
      workerHostHandler: async () => undefined,
      isolatedEnvironment: {},
    },
    () => engine as unknown as EngineClient,
  );
  const phases: string[] = [];
  const unsubscribe = runtime.subscribe((state) => phases.push(state.phase));

  await expect(runtime.start()).resolves.toMatchObject({ phase: "ready" });
  const token =
    engine.startBot.mock.calls[0][1].DOOLITTLE_DESKTOP_CONTROL_TOKEN;
  expect(token).toMatch(/^[0-9a-f]{64}$/u);
  expect(runtime.operatorInventoryHeaders()).toEqual({});
  await expect(runtime.stopAllOwnedExecutions()).rejects.toThrow(
    "did not confirm execution stop",
  );
  expect(fetchRuntime).toHaveBeenCalledWith(
    "http://127.0.0.1:9001/runtime/executions/stop-all",
    expect.objectContaining({
      method: "POST",
      headers: { "x-doolittle-desktop-control-token": token },
    }),
  );
  await runtime.stop();
  expect(engine.stopBot).toHaveBeenCalledOnce();
  expect(phases).toEqual(["booting", "ready", "stopped"]);
  unsubscribe();
});

it("keeps the app open and releases the startup hold when shutdown is unconfirmed", async () => {
  const allowStarts = vi.fn();
  const stopOwnedRuntimes = vi
    .fn()
    .mockRejectedValueOnce(new Error("Worker stop unconfirmed"))
    .mockResolvedValueOnce(undefined);
  const afterStopped = vi.fn(async () => undefined);
  const quit = vi.fn();
  const onFailure = vi.fn();
  const handleQuit = createDesktopQuitHandler({
    stopOwnedRuntimes,
    holdRuntimeStarts: () => allowStarts,
    afterStopped,
    setQuitting: vi.fn(),
    quit,
    onFailure,
  });
  const event = { preventDefault: vi.fn() };
  await handleQuit(event);
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(allowStarts).toHaveBeenCalledOnce();
  expect(onFailure).toHaveBeenCalledOnce();
  expect(afterStopped).not.toHaveBeenCalled();
  expect(quit).not.toHaveBeenCalled();

  await handleQuit(event);
  expect(afterStopped).toHaveBeenCalledOnce();
  expect(quit).toHaveBeenCalledOnce();
});

it("quits anyway when runtime confirmation never arrives", async () => {
  vi.useFakeTimers();
  try {
    const quit = vi.fn();
    const onFailure = vi.fn();
    const onStopTimeout = vi.fn();
    const handleQuit = createDesktopQuitHandler({
      stopOwnedRuntimes: () => new Promise<void>(() => {}),
      afterStopped: async () => undefined,
      setQuitting: vi.fn(),
      quit,
      onFailure,
      runtimeStopTimeoutMs: 500,
      onStopTimeout,
    });
    const event = { preventDefault: vi.fn() };
    const attempt = handleQuit(event);
    expect(quit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    await attempt;
    // A wedged runtime must never strand the user — or an update install,
    // whose macOS installer aborts while any app instance is still alive.
    expect(onStopTimeout).toHaveBeenCalledOnce();
    expect(quit).toHaveBeenCalledOnce();
    expect(onFailure).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("quits after every runtime exits even if desktop UI cleanup fails", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const quit = vi.fn();
  const onFailure = vi.fn();
  try {
    const handleQuit = createDesktopQuitHandler({
      stopOwnedRuntimes: async () => undefined,
      afterStopped: async () => {
        throw new Error("Object has been destroyed");
      },
      setQuitting: vi.fn(),
      quit,
      onFailure,
    });
    await handleQuit({ preventDefault: vi.fn() });
    expect(quit).toHaveBeenCalledOnce();
    expect(onFailure).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  } finally {
    warn.mockRestore();
  }
});

it("cannot admit ACP work after its foreground claim receipt is abandoned", async () => {
  const scope = { sessionId: "conversation", workspacePath: "/workspace" };
  const registry = {
    resolveVerifiedConversationWorkspace: async () => scope,
    bindRun: vi.fn(),
    assertRunOwner: vi.fn(),
    catalog: { stableDefaultBotId: () => "lead" },
    conversations: {
      getRun: () => ({ ...scope, botId: "lead" }),
    },
  } as unknown as BotProcessRegistry;
  const admission = new DesktopExecutionAdmission();
  const { workerHostHandler, workerHostOnAbandonedResult } =
    createWorkerHostBridge({
      getRegistry: () => registry,
      botId: "default",
      admission,
    });
  const foreground = {
    operation: "execution.claim",
    payload: { sessionId: "conversation", runId: "parent", kind: "foreground" },
  } as const;
  const signal = new AbortController().signal;
  const decision = await workerHostHandler?.(foreground, signal);
  expect(decision).toMatchObject({ accepted: true });
  workerHostOnAbandonedResult?.(foreground, decision);
  expect(admission.list()).toEqual([]);
  await expect(
    workerHostHandler?.(
      {
        operation: "execution.claim",
        payload: {
          sessionId: "conversation",
          runId: "child",
          parentRunId: "parent",
          kind: "automatic-acp",
        },
      },
      signal,
    ),
  ).rejects.toThrow("matching foreground run");
});

it("queues writes to the same or nested workspace and admits sibling work", async () => {
  const admission = new DesktopExecutionAdmission({ maxConcurrent: 3 });
  const root = resolve("fixtures/workspace");
  const claim = (runId: string, mutationRoot: string) => ({
    botId: runId,
    runId,
    sessionId: runId,
    kind: "foreground" as const,
    mutationRoot,
  });

  const owner = admission.claim(claim("owner", root));
  if (!owner.accepted) throw new Error("Initial write lease was rejected.");
  expect(admission.claim(claim("same", root))).toEqual({
    accepted: false,
    reason: "mutation_conflict",
  });
  const queued = admission.acquire(claim("child", resolve(root, "..drafts")));
  expect(admission.snapshot().pending).toBe(1);
  expect(
    admission.claim(claim("sibling", resolve(root, "../..other"))),
  ).toMatchObject({ accepted: true });

  expect(
    admission.release({
      botId: "owner",
      runId: "owner",
      leaseId: owner.leaseId,
    }),
  ).toBe(true);
  await expect(queued).resolves.toMatchObject({ accepted: true });
  expect(admission.claim(claim("parent", root))).toEqual({
    accepted: false,
    reason: "mutation_conflict",
  });
});

it("resumes a chat stream from its last cursor with one terminal event", async () => {
  const delta = 'event: response.output_text.delta\ndata: {"event_id":1}\n\n';
  const complete = 'event: response.completed\ndata: {"event_id":2}\n\n';
  const fetchRuntime = vi
    .fn()
    .mockResolvedValueOnce(new Response(delta))
    .mockResolvedValueOnce(new Response(delta + complete + complete));
  const onEvent = vi.fn();
  await followChatEventStream({
    runtimeUrl: "http://localhost",
    requestId: "run",
    signal: new AbortController().signal,
    fetchRuntime,
    onEvent,
  });
  expect(fetchRuntime.mock.calls.map(([url]) => url)).toEqual([
    "http://localhost/chat/runs/run/events?after=0",
    "http://localhost/chat/runs/run/events?after=1",
  ]);
  expect(onEvent.mock.calls.map(([, id, terminal]) => [id, terminal])).toEqual([
    [1, false],
    [2, true],
  ]);
});

it("retries a stream-level error and forwards a replay gap before a durable terminal error", async () => {
  const delta = 'event: response.output_text.delta\ndata: {"event_id":1}\n\n';
  const transport = 'event: error\ndata: {"message":"Stream failed."}\n\n';
  const gap = 'event: response.notice\ndata: {"code":"replay_gap"}\n\n';
  const terminal = 'event: error\ndata: {"event_id":3}\n\n';
  const fetchRuntime = vi
    .fn()
    .mockResolvedValueOnce(new Response(delta + transport))
    .mockResolvedValueOnce(new Response(gap + terminal));
  const onEvent = vi.fn();

  await followChatEventStream({
    runtimeUrl: "http://localhost",
    requestId: "run",
    signal: new AbortController().signal,
    fetchRuntime,
    onEvent,
  });

  expect(fetchRuntime).toHaveBeenLastCalledWith(
    "http://localhost/chat/runs/run/events?after=1",
    expect.anything(),
  );
  expect(
    onEvent.mock.calls.map(([frame, id, ended]) => [frame.event, id, ended]),
  ).toEqual([
    ["response.output_text.delta", 1, false],
    ["response.notice", undefined, false],
    ["error", 3, true],
  ]);
});
