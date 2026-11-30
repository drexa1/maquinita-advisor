import {app, BrowserWindow, ipcMain, Menu, nativeTheme, screen} from "electron";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type {WidgetPreferences} from "./types/global";

const testProfile = process.argv.find(arg => arg.startsWith("--test-profile="));
if (testProfile)
    app.setPath("userData", testProfile.slice("--test-profile=".length));

const WIDTH = 408;
const HEIGHT = 704;
let win: BrowserWindow | null = null;
let state: Omit<WidgetPreferences, "supportsFrost"> & {position?: {x: number; y: number}} = {
    opacity: 0.66, pinned: false, frosted: false
};
let saveTimer: ReturnType<typeof setTimeout>;
const supportsFrost = process.platform === "darwin" ||
    (process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621);
const stateFile = () => path.join(app.getPath("userData"), "widget.json");

function saveState() {
    if (win && !win.isDestroyed()) {
        const {x, y} = win.getBounds();
        state.position = {x, y};
    }
    try {
        fs.mkdirSync(app.getPath("userData"), {recursive: true});
        fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2));
    } catch (error) {
        console.warn("Could not save widget preferences:", error);
    }
}

function preferences(): WidgetPreferences {
    return {opacity: state.opacity, pinned: state.pinned, frosted: state.frosted, supportsFrost};
}

function applyFrost() {
    if (!win) return;
    if (process.platform === "darwin") {
        win.setVibrancy(state.frosted ? "under-window" : null);
    } else if (supportsFrost) {
        win.setBackgroundMaterial(state.frosted ? "acrylic" : "none");
        if (!state.frosted) win.setBackgroundColor("#00000000");
    }
}

function createWindow() {
    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(WIDTH, area.width);
    const height = Math.min(HEIGHT, area.height);
    let position = {x: area.x + area.width - width - 24, y: area.y + Math.round((area.height - height) / 2)};
    const saved = state.position;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        const target = screen.getDisplayMatching({...saved, width, height}).workArea;
        position = {
            x: Math.max(target.x, Math.min(saved.x, target.x + target.width - width)),
            y: Math.max(target.y, Math.min(saved.y, target.y + target.height - height)),
        };
    }
    const window = new BrowserWindow({
        width, height, ...position,
        title: "Maquinita Advisor",
        frame: false,
        transparent: true,
        backgroundColor: "#00000000",
        hasShadow: false,
        thickFrame: false,
        resizable: false,
        maximizable: false,
        fullscreenable: false,
        alwaysOnTop: state.pinned,
        show: false,
        vibrancy: process.platform === "darwin" && state.frosted ? "under-window" : undefined,
        visualEffectState: "active",
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    win = window;
    if (state.frosted) applyFrost();
    window.webContents.setWindowOpenHandler(() => ({action: "deny"}));
    window.webContents.on("will-navigate", event => event.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.once("ready-to-show", () => window.show());
    window.on("move", () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(saveState, 250);
    });
    window.on("close", () => { clearTimeout(saveTimer); saveState(); });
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
            const saved: Partial<typeof state> = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
            state = {
                opacity: typeof saved.opacity === "number" && Number.isFinite(saved.opacity)
                    ? Math.max(0.15, Math.min(0.95, saved.opacity)) : 0.66,
                pinned: saved.pinned === true,
                frosted: supportsFrost && saved.frosted === true,
                position: saved.position,
            };
        } catch {}
        nativeTheme.themeSource = "dark";
        Menu.setApplicationMenu(null);
        ipcMain.handle("widget:preferences", () => preferences());
        ipcMain.handle("widget:update", (event, update: Partial<WidgetPreferences>) => {
            if (!win || event.sender !== win.webContents || !update || typeof update !== "object") return preferences();
            if (typeof update.opacity === "number" && Number.isFinite(update.opacity)) {
                state.opacity = Math.max(0.15, Math.min(0.95, update.opacity));
            }
            if (typeof update.pinned === "boolean") { state.pinned = update.pinned; win.setAlwaysOnTop(state.pinned); }
            if (typeof update.frosted === "boolean") { state.frosted = supportsFrost && update.frosted; applyFrost(); }
            saveState();
            return preferences();
        });
        ipcMain.on("widget:control", (event, action: string) => {
            if (!win || event.sender !== win.webContents) return;
            if (action === "minimize") win.minimize();
            if (action === "close") win.close();
        });
        createWindow();
        app.on("activate", () => { if (!win) createWindow(); });
    });
    app.on("window-all-closed", () => app.quit());
}
