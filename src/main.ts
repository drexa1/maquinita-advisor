import {app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, screen} from "electron";
import type {Point, Rectangle} from "electron";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {parse, stringify} from "smol-toml";
import type {WindowAction, WidgetState, WidgetConfig} from "./types/global";
import {getWindowBounds} from "./window-layout";

const testProfile = process.argv.find(arg => arg.startsWith("--test-profile="));
if (testProfile) app.setPath("userData", testProfile.slice("--test-profile=".length));

let win: BrowserWindow | null = null;
let config: WidgetConfig;
let position: Point | undefined;
let restoreBounds: Rectangle | null = null;
let maximized = false;
let saveTimer: ReturnType<typeof setTimeout>;
const templatePath = path.join(app.getAppPath(), "public", "config", "app.toml");
const configPath = app.isPackaged || testProfile ? path.join(app.getPath("userData"), "app.toml") : templatePath;
const supportsFrost = process.platform === "darwin" ||
    (process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621);
const nativeSnap = process.platform === "win32";
const nativeMaximize = nativeSnap || (process.platform === "linux" && Boolean(process.env.WAYLAND_DISPLAY));

function loadConfig() {
    if (!fs.existsSync(configPath)) {
        fs.mkdirSync(path.dirname(configPath), {recursive: true});
        fs.copyFileSync(templatePath, configPath);
    }
    const {x, y, ...settings} = parse(fs.readFileSync(configPath, "utf8")).window as unknown as WidgetConfig & Partial<Point>;
    config = settings;
    if (typeof x === "number" && typeof y === "number") position = {x, y};
}

function saveConfig() {
    if (!win || win.isDestroyed()) return;
    const bounds = restoreBounds ?? win.getNormalBounds();
    const {x, y} = bounds;
    if (nativeSnap && !win.isMaximized() && !win.isSnapped() && !win.isMinimized()) {
        config.width = bounds.width;
        config.height = bounds.height;
    }
    try {
        fs.writeFileSync(configPath, stringify({window: {...config, x, y}}));
    } catch (error) {
        console.warn("Could not save widget configuration:", error);
    }
}

function state(): WidgetState {
    return {opacity: config.opacity, locked: config.locked, pinned: config.pinned, maximized, nativeSnap};
}

function notifyState() {
    win?.webContents.send("widget:state", state());
}

function toggleMaximize() {
    if (!win) return;
    if (nativeMaximize) {
        win.isMaximized() ? win.unmaximize() : win.maximize();
        return;
    }
    if (restoreBounds) {
        win.setBounds(restoreBounds);
        restoreBounds = null;
        maximized = false;
    } else {
        const current = win.getBounds();
        const area = screen.getDisplayMatching(current).workArea;
        restoreBounds = getWindowBounds(area, {...config, alignment: "manual"}, current);
        win.setBounds(area);
        maximized = true;
    }
    win.setMovable(!config.locked && !maximized);
    notifyState();
}

function createWindow() {
    const display = position
        ? screen.getDisplayMatching({...position, width: config.width, height: config.height})
        : screen.getPrimaryDisplay();
    const bounds = getWindowBounds(display.workArea, config, position);
    const window = new BrowserWindow({
        ...bounds,
        title: "Maquinita Advisor",
        frame: false,
        transparent: !nativeSnap,
        backgroundColor: nativeSnap && !(supportsFrost && config.frosted) ? "#10202b" : "#00000000",
        backgroundMaterial: nativeSnap && supportsFrost && config.frosted ? "acrylic" : undefined,
        hasShadow: nativeSnap,
        thickFrame: nativeSnap,
        resizable: nativeSnap,
        movable: !config.locked,
        maximizable: true,
        fullscreenable: false,
        alwaysOnTop: config.pinned,
        show: false,
        vibrancy: process.platform === "darwin" && config.frosted ? "under-window" : undefined,
        visualEffectState: "active",
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    win = window;
    window.webContents.setWindowOpenHandler(() => ({action: "deny"}));
    window.webContents.on("will-navigate", event => event.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.once("ready-to-show", () => {
        window.setBounds(bounds);
        window.show();
    });
    window.on("move", () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(saveConfig, 250);
    });
    window.on("resize", () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(saveConfig, 250);
    });
    window.on("maximize", () => { maximized = true; notifyState(); });
    window.on("unmaximize", () => { maximized = false; notifyState(); });
    window.on("close", () => { clearTimeout(saveTimer); saveConfig(); });
    window.on("closed", () => { win = null; });
    window.webContents.on("before-input-event", (event, input) => {
        if ((input.control || input.meta) && input.key.toLowerCase() === "q") {
            event.preventDefault();
            app.quit();
        }
    });
    void window.loadFile(path.join(__dirname, "..", "index.html"));
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on("second-instance", () => { if (win) { win.restore(); win.show(); win.focus(); } });
    app.whenReady().then(() => {
        try {
            loadConfig();
        } catch (error) {
            dialog.showErrorBox("Cannot load app.toml", configPath + "\n\n" + error);
            app.quit();
            return;
        }
        nativeTheme.themeSource = "dark";
        Menu.setApplicationMenu(null);
        ipcMain.handle("widget:state", () => state());
        ipcMain.handle("widget:control", (event, action: WindowAction) => {
            if (!win || event.sender !== win.webContents) return state();
            switch (action) {
                case "lock":
                    config.locked = !config.locked;
                    win.setMovable(!config.locked && (!maximized || nativeSnap));
                    break;
                case "pin":
                    config.pinned = !config.pinned;
                    win.setAlwaysOnTop(config.pinned);
                    break;
                case "minimize":
                    win.minimize();
                    break;
                case "maximize":
                    toggleMaximize();
                    break;
                case "close":
                    win.close();
                    return state();
            }
            saveConfig();
            notifyState();
            return state();
        });
        createWindow();
        app.on("activate", () => { if (!win) createWindow(); });
    });
    app.on("window-all-closed", () => app.quit());
}
