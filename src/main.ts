import {app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, screen} from "electron";
import type {Point, Rectangle} from "electron";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {parse, stringify} from "smol-toml";
import type {WindowAction, WidgetState} from "./types/global";

const testProfile = process.argv.find(arg => arg.startsWith("--test-profile="));
if (testProfile) app.setPath("userData", testProfile.slice("--test-profile=".length));

let win: BrowserWindow | null = null;
let config = {width: 408, height: 260, opacity: 0.66, frosted: false, pinned: false, locked: false};
let position: Point | undefined;
let restoreBounds: Rectangle | null = null;
let maximized = false;
let saveTimer: ReturnType<typeof setTimeout>;
const templatePath = path.join(app.getAppPath(), "public", "config", "app.toml");
const configPath = app.isPackaged || testProfile ? path.join(app.getPath("userData"), "app.toml") : templatePath;
const supportsFrost = process.platform === "darwin" ||
    (process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621);
const nativeMaximize = process.platform === "linux" && Boolean(process.env.WAYLAND_DISPLAY);

function loadConfig() {
    if (!fs.existsSync(configPath)) {
        fs.mkdirSync(path.dirname(configPath), {recursive: true});
        fs.copyFileSync(templatePath, configPath);
    }
    const {x, y, ...settings} = parse(fs.readFileSync(configPath, "utf8")).window as Partial<typeof config> & Partial<Point>;
    config = {...config, ...settings};
    if (typeof x === "number" && typeof y === "number") position = {x, y};
}

function saveConfig() {
    if (!win || win.isDestroyed()) return;
    const {x, y} = restoreBounds ?? win.getBounds();
    try {
        fs.writeFileSync(configPath, stringify({window: {...config, x, y}}));
    } catch (error) {
        console.warn("Could not save widget configuration:", error);
    }
}

function state(): WidgetState {
    return {opacity: config.opacity, locked: config.locked, pinned: config.pinned, maximized};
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
        restoreBounds = win.getBounds();
        win.setBounds(screen.getDisplayMatching(restoreBounds).workArea);
        maximized = true;
    }
    win.setMovable(!config.locked && !maximized);
    notifyState();
}

function createWindow() {
    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(config.width, area.width);
    const height = Math.min(config.height, area.height);
    let origin = {x: area.x + area.width - width - 24, y: area.y + Math.round((area.height - height) / 2)};
    if (position) {
        const target = screen.getDisplayMatching({...position, width, height}).workArea;
        origin = {
            x: Math.max(target.x, Math.min(position.x, target.x + target.width - width)),
            y: Math.max(target.y, Math.min(position.y, target.y + target.height - height)),
        };
    }
    const window = new BrowserWindow({
        width, height, ...origin,
        title: "Maquinita Advisor",
        frame: false,
        transparent: true,
        backgroundColor: "#00000000",
        hasShadow: false,
        thickFrame: false,
        resizable: false,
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
    if (process.platform === "win32" && supportsFrost && config.frosted) window.setBackgroundMaterial("acrylic");
    window.webContents.setWindowOpenHandler(() => ({action: "deny"}));
    window.webContents.on("will-navigate", event => event.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.once("ready-to-show", () => window.show());
    window.on("move", () => {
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
                    win.setMovable(!config.locked && !maximized);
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