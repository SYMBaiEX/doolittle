import { app, Menu, type MenuItemConstructorOptions } from "electron";
import type { DesktopCommand, WorkspacePickResult } from "../shared/contracts";

export interface ApplicationMenuDependencies {
  sendAppCommand: (command: DesktopCommand) => void;
  pickWorkspace: () => Promise<WorkspacePickResult>;
  reportWorkspacePickerError: (error: unknown) => void;
  restoreDefaultInterface: () => void;
  installInterface: () => Promise<unknown> | undefined;
  stopAllOwnedConversations: () => Promise<unknown> | undefined;
  reportInterfaceError: () => void;
}

export function installApplicationMenu({
  sendAppCommand,
  pickWorkspace,
  reportWorkspacePickerError,
  restoreDefaultInterface,
  installInterface,
  stopAllOwnedConversations,
  reportInterfaceError,
}: ApplicationMenuDependencies): void {
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CommandOrControl+,",
                click: () => sendAppCommand("settings"),
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Open workspace…",
          accelerator: "CommandOrControl+O",
          click: () => void pickWorkspace().catch(reportWorkspacePickerError),
        },
        { type: "separator" },
        {
          label: "New conversation",
          accelerator: "CommandOrControl+N",
          click: () => sendAppCommand("new-chat"),
        },
        {
          label: "Open command palette",
          accelerator: "CommandOrControl+K",
          click: () => sendAppCommand("command-palette"),
        },
        ...(process.platform === "darwin"
          ? []
          : [
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CommandOrControl+,",
                click: () => sendAppCommand("settings"),
              },
              { type: "separator" as const },
              { role: "quit" as const },
            ]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Toggle chat terminal",
          accelerator: "CommandOrControl+J",
          click: () => sendAppCommand("toggle-terminal"),
        },
        { type: "separator" },
        {
          label: "Toggle navigation",
          accelerator: "CommandOrControl+Shift+B",
          click: () => sendAppCommand("toggle-sidebar"),
        },
        {
          label: "Toggle context panel",
          accelerator: "CommandOrControl+Alt+I",
          click: () => sendAppCommand("toggle-inspector"),
        },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Interface",
      submenu: [
        {
          label: "Restore default interface",
          accelerator: "CommandOrControl+Shift+R",
          click: () => restoreDefaultInterface(),
        },
        {
          label: "Install local interface…",
          click: () => {
            const installation = installInterface();
            void installation
              ?.then(() => sendAppCommand("settings"))
              .catch(reportInterfaceError);
          },
        },
        {
          label: "Manage interface access…",
          click: () => sendAppCommand("settings"),
        },
        { type: "separator" },
        {
          label: "Stop all conversations",
          click: () =>
            void stopAllOwnedConversations()?.catch(reportInterfaceError),
        },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(process.platform === "darwin"
          ? [{ type: "separator" as const }, { role: "front" as const }]
          : [{ role: "close" as const }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
