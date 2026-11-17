import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  shell,
  type MenuItemConstructorOptions,
  type NativeImage,
} from "electron";
import * as fs from "fs";
import * as path from "path";
import { createServer } from "./server";

const PORT = 3001;
const APP_NAME = "K2 Studio";
let mainWindow: BrowserWindow | null = null;

app.setName(APP_NAME);
process.title = APP_NAME;

function resolveOutDir(): string {
  const candidates = [
    path.join(app.getAppPath(), "out"),
    path.join(process.cwd(), "out"),
    path.join(app.getAppPath(), "..", "out"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "index.html"))) return candidate;
  }
  return candidates[0];
}

function resolveAppIcon(): string {
  const candidates = [
    path.join(app.getAppPath(), "out", "logo.png"),
    path.join(app.getAppPath(), "public", "logo.png"),
    path.join(process.cwd(), "public", "logo.png"),
    path.join(process.cwd(), "out", "logo.png"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0];
}

function createAppIcon(size: number): NativeImage {
  const icon = nativeImage.createFromPath(resolveAppIcon());
  return icon.isEmpty() ? icon : icon.resize({ width: size, height: size, quality: "best" });
}

function showAboutDialog(): void {
  const options = {
    type: "info" as const,
    title: `About ${APP_NAME}`,
    message: APP_NAME,
    detail: `Version ${app.getVersion()}\nKhmer video dubbing and editing tools.`,
    icon: createAppIcon(128),
    buttons: ["OK"],
  };
  if (mainWindow) void dialog.showMessageBox(mainWindow, options);
  else void dialog.showMessageBox(options);
}

function createApplicationMenu(): void {
  // Native macOS role labels use the current application name.
  app.setName(APP_NAME);

  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{
      label: `${APP_NAME}`,
      submenu: [
        { label: `About ${APP_NAME}`, click: showAboutDialog },
        { type: "separator" as const },
        { label: `Hide ${APP_NAME}`, role: "hide" as const },
        { label: "Hide Others", role: "hideOthers" as const },
        { label: "Show All", role: "unhide" as const },
        { type: "separator" as const },
        { label: `Quit ${APP_NAME}`, role: "quit" as const },
      ],
    }] : []),
    {
      label: "File",
      submenu: [
        { label: "Reload Workspace", accelerator: "CmdOrCtrl+R", role: "reload" },
        { type: "separator" },
        process.platform === "darwin" ? { role: "close" } : { role: "quit" },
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
        { role: "delete" },
        { type: "separator" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "selectAll" },
      ],
    },
    {
      label: "Help",
      submenu: [
        { label: `About ${APP_NAME}`, click: showAboutDialog },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 1200,
    minHeight: 760,
    backgroundColor: "#0f1115",
    icon: createAppIcon(512),
    show: true,
    autoHideMenuBar: true,
    title: "K2 Studio",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.DAI_DEV;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL(`http://localhost:${PORT}`);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  if (process.platform === "darwin") app.dock.setIcon(createAppIcon(512));
  createApplicationMenu();
  const outDir = resolveOutDir();
  const server = createServer(outDir);
  const httpServer = server.listen(PORT, "127.0.0.1", () => {
    console.log(`K2 Studio backend listening on http://localhost:${PORT}`);
    createWindow();
  });
  httpServer.on("error", (error: Error) => {
    console.error("Backend server error:", error);
    dialog.showErrorBox("K2 Studio could not start", `The local backend could not start. Close any other instance using port ${PORT} and try again.\n\n${error.message}`);
    app.quit();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
