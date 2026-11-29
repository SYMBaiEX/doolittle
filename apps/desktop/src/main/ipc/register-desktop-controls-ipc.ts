import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from "electron";
import type { DesktopUpdateState } from "../../shared/contracts";
import {
  type DesktopIpcInvokeChannel,
  desktopIpcChannels,
} from "../../shared/ipc-channels";
import type { DesktopControlIpcDependencies } from "./ipc-validation";
import {
  validateProviderAuthProvider,
  validateProviderAuthStartOptions,
} from "./ipc-validation";

type RegisterHandler = (
  channel: DesktopIpcInvokeChannel,
  handler: Parameters<IpcMain["handle"]>[1],
) => void;

export interface DesktopControlIpcRegistrationContext {
  desktopControls: DesktopControlIpcDependencies;
  getMainWindow: () => BrowserWindow | null;
  registerHandler: RegisterHandler;
}

export interface ProviderAuthIpcRegistrationContext {
  desktopControls: DesktopControlIpcDependencies | undefined;
  registerHandler: RegisterHandler;
}

export function registerDesktopControlIpcHandlers(
  context: DesktopControlIpcRegistrationContext,
): () => void {
  const { desktopControls, getMainWindow, registerHandler } = context;
  const { event: eventChannels, invoke: invokeChannels } = desktopIpcChannels;
  const emitUpdateState = (state: DesktopUpdateState) => {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send(eventChannels.updateState, state);
  };
  const unsubscribeUpdates = desktopControls.updates.subscribe(emitUpdateState);

  registerHandler(
    invokeChannels.desktopLifecycleState,
    desktopControls.getLifecycleState,
  );
  registerHandler(
    invokeChannels.desktopSetBackgroundMode,
    (_event, enabled: unknown) => {
      if (typeof enabled !== "boolean")
        throw new Error("Background mode must be a boolean.");
      return desktopControls.setKeepRunningInBackground(enabled);
    },
  );
  registerHandler(
    invokeChannels.updateGetState,
    desktopControls.updates.getState,
  );
  registerHandler(invokeChannels.updateCheck, () =>
    desktopControls.updates.check(),
  );
  registerHandler(invokeChannels.updateDownload, () =>
    desktopControls.updates.download(),
  );
  registerHandler(invokeChannels.updateInstall, () =>
    desktopControls.updates.install(),
  );

  return unsubscribeUpdates;
}

export function registerProviderAuthIpcHandlers(
  context: ProviderAuthIpcRegistrationContext,
): void {
  const { desktopControls, registerHandler } = context;
  const { invoke: invokeChannels } = desktopIpcChannels;

  registerHandler(
    invokeChannels.providerAuthStart,
    (
      _event: IpcMainInvokeEvent,
      unsafeProvider: unknown,
      unsafeOptions: unknown,
    ) => {
      if (!desktopControls?.providerAuth) {
        throw new Error("Provider sign in is unavailable in this build.");
      }
      return desktopControls.providerAuth.start(
        validateProviderAuthProvider(unsafeProvider),
        validateProviderAuthStartOptions(unsafeOptions),
      );
    },
  );
  registerHandler(
    invokeChannels.providerAuthState,
    (_event: IpcMainInvokeEvent, unsafeProvider: unknown) => {
      if (!desktopControls?.providerAuth) {
        throw new Error("Provider sign in is unavailable in this build.");
      }
      return desktopControls.providerAuth.getState(
        validateProviderAuthProvider(unsafeProvider),
      );
    },
  );
  registerHandler(
    invokeChannels.providerAuthSubmitCode,
    (_event: IpcMainInvokeEvent, unsafeProvider: unknown) => {
      if (!desktopControls?.providerAuth) {
        throw new Error("Provider sign in is unavailable in this build.");
      }
      return desktopControls.providerAuth.submitCodeFromClipboard(
        validateProviderAuthProvider(unsafeProvider),
      );
    },
  );
  registerHandler(
    invokeChannels.providerAuthCancel,
    (_event: IpcMainInvokeEvent, unsafeProvider: unknown) => {
      if (!desktopControls?.providerAuth) {
        throw new Error("Provider sign in is unavailable in this build.");
      }
      return desktopControls.providerAuth.cancel(
        validateProviderAuthProvider(unsafeProvider),
      );
    },
  );
  registerHandler(
    invokeChannels.providerAuthAcknowledge,
    (_event: IpcMainInvokeEvent, unsafeProvider: unknown) => {
      if (!desktopControls?.providerAuth) {
        throw new Error("Provider sign in is unavailable in this build.");
      }
      return desktopControls.providerAuth.acknowledge(
        validateProviderAuthProvider(unsafeProvider),
      );
    },
  );
}
