import type {Point, Rectangle} from "electron";
import {BrowserWindow, Menu, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, screen, shell} from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {parse, stringify} from "smol-toml";
import {installTrayMenu} from "./tray-menu";
import {keepAcrylicActive} from "./acrylic";
import {getWindowBounds, positionWindowInPixels} from "./position";
import {loadAssets, reorderAssets, watchAssets} from "../data/assets";

import type {WidgetConfig, WindowAction} from "../types/global";

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let config: WidgetConfig;
let position: Point | undefined;
let restoreBounds: Rectangle | null = null;
let saveTimer: ReturnType<typeof setTimeout>;
const templatePath = path.join(app.getAppPath(), "public", "config", "ui.toml");
const configPath = app.isPackaged ? path.join(app.getPath("userData"), "ui.toml") : templatePath;
const assetsTemplate = path.join(app.getAppPath(), "public", "config", "assets.toml");
const assetsPath = app.isPackaged ? path.join(app.getPath("userData"), "assets.toml") : assetsTemplate;
const nativeMaximize = process.platform === "linux" && Boolean(process.env.WAYLAND_DISPLAY);
const supportsAcrylic = process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621;

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on("second-instance", showWidget);
    app.on("before-quit", () => { quitting = true; });
    app.on("will-quit", () => tray?.destroy());
    app.whenReady().then(() => {
        try {
            loadConfig();
        } catch (error) {
            dialog.showErrorBox("Cannot load ui.toml", configPath + "\n\n" + error);
            app.quit();
            return;
        }
        nativeTheme.themeSource = "dark";
        Menu.setApplicationMenu(null);
        if (!fs.existsSync(assetsPath))
            fs.copyFileSync(assetsTemplate, assetsPath);
        const stopWatchingAssets = watchAssets(assetsPath, () => win?.webContents.send("assets:changed"));
        app.once("will-quit", stopWatchingAssets);
        ipcMain.handle("assets:load", () => loadAssets(assetsPath));
        ipcMain.handle("assets:reorder", (_event, ids: string[]) => reorderAssets(assetsPath, ids));
        ipcMain.handle("assets:manage", async () => {
            const error = await shell.openPath(assetsPath);
            if (error) throw new Error(error);
        });
        ipcMain.handle("widget:state", () => ({opacity: config.opacity, locked: config.locked, maximized: restoreBounds !== null || Boolean(win?.isMaximized()), nativeSnap: supportsAcrylic && config.frosted}));
        ipcMain.handle("widget:control", (event, action: WindowAction) => {
            if (!win || event.sender !== win.webContents) return {opacity: config.opacity, locked: config.locked, maximized: restoreBounds !== null || Boolean(win?.isMaximized()), nativeSnap: supportsAcrylic && config.frosted};
            switch (action) {
                case "lock":
                    config.locked = !config.locked;
                    win.setMovable(!config.locked && ((restoreBounds === null && !win.isMaximized()) || (supportsAcrylic && config.frosted)));
                    win.setResizable(!config.locked && ((supportsAcrylic && config.frosted) || (restoreBounds === null && !win.isMaximized())));
                    break;
                case "minimize":
                    win.hide();
                    break;
                case "maximize":
                    toggleMaximize();
                    break;
                case "close":
                    win.close();
                    return {opacity: config.opacity, locked: config.locked, maximized: restoreBounds !== null || Boolean(win?.isMaximized()), nativeSnap: supportsAcrylic && config.frosted};
            }
            saveConfig();
            const state = {opacity: config.opacity, locked: config.locked, maximized: restoreBounds !== null || Boolean(win?.isMaximized()), nativeSnap: supportsAcrylic && config.frosted};
            win?.webContents.send("widget:state", state);
            return state;
        });
        createTray();
        if (process.platform === "darwin") app.dock?.hide();
        createWindow();
        app.on("activate", showWidget);
    });
    app.on("window-all-closed", () => app.quit());
}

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
    const {x, y, width, height} = restoreBounds ?? win.getNormalBounds();
    if (!config.locked) {
        config.width = width;
        config.height = height;
    }
    try {
        fs.writeFileSync(configPath, stringify({window: {...config, x, y}}).trimEnd());
    } catch (error) {
        console.warn("Could not save widget configuration:", error);
    }
}

function showWidget() {
    if (!win) createWindow();
    if (win?.isMinimized()) win.restore();
    win?.show();
    win?.focus();
}

function createTray() {
    const directory = path.join(app.getAppPath(), "public", "assets", "favicon");
    const filename = process.platform === "win32" ? "tray.ico" : process.platform === "darwin" ? "trayMac.png" : "tray.png";
    const icon = nativeImage.createFromPath(path.join(directory, filename));
    tray = new Tray(icon);
    tray.setToolTip("Maquinita Advisor");
    installTrayMenu(tray, {show: showWidget, hide: () => win?.hide(), quit: () => app.quit()});
    if (process.platform !== "darwin") tray.on("click", showWidget);
    tray.on("double-click", showWidget);
}

function toggleMaximize() {
    if (!win) return;
    if ((supportsAcrylic && config.frosted) || nativeMaximize) {
        win.setMinimumSize(0, 0);
        win.setMaximumSize(0, 0);
        win.isMaximized() ? win.unmaximize() : win.maximize();
        return;
    }
    if (restoreBounds) {
        win.setBounds(restoreBounds);
        restoreBounds = null;
    } else {
        const current = win.getBounds();
        const area = screen.getDisplayMatching(current).workArea;
        restoreBounds = getWindowBounds(area, {...config, alignment: "manual"}, current);
        win.setBounds(area);
    }
    win.setMovable(!config.locked && restoreBounds === null && !win.isMaximized());
    win.setResizable(!config.locked && ((supportsAcrylic && config.frosted) || (restoreBounds === null && !win.isMaximized())));
    win.webContents.send("widget:state", {opacity: config.opacity, locked: config.locked, maximized: restoreBounds !== null || win.isMaximized(), nativeSnap: supportsAcrylic && config.frosted});
}

function createWindow() {
    const display = position
        ? screen.getDisplayMatching({...position, width: config.width, height: config.height})
        : screen.getPrimaryDisplay();
    const bounds = getWindowBounds(display.workArea, config, position);
    const nativeSnap = supportsAcrylic && config.frosted;
    const window = new BrowserWindow({
        ...bounds,
        title: "Maquinita Advisor",
        frame: false,
        transparent: !nativeSnap,
        backgroundColor: "#00000000",
        hasShadow: nativeSnap,
        thickFrame: nativeSnap,
        roundedCorners: true,
        accentColor: false,
        resizable: !config.locked,
        movable: !config.locked,
        maximizable: true,
        fullscreenable: false,
        skipTaskbar: true,
        icon: path.join(app.getAppPath(), "public", "assets", "favicon", "tray.png"),
        show: false,
        vibrancy: process.platform === "darwin" && config.frosted ? "under-window" : undefined,
        visualEffectState: "active",
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        }
    });
    win = window;
    if (nativeSnap) keepAcrylicActive(window, config.opacity);
    window.webContents.setWindowOpenHandler(() => ({action: "deny"}));
    window.webContents.on("will-navigate", event => event.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.once("ready-to-show", () => {
        if (config.maximized) {
            toggleMaximize();
            window.show();
        } else {
            window.setBounds(bounds);
            window.show();
            if (process.platform === "win32") {
                window.setMinimumSize(0, 0);
                window.setMaximumSize(0, 0);
                positionWindowInPixels(window, config, display.scaleFactor, position);
            }
        }
    });
    window.on("resize", () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(saveConfig, 250);
    });
    window.on("move", () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(saveConfig, 250);
    });
    window.on("maximize", () => window.webContents.send("widget:state", {opacity: config.opacity, locked: config.locked, maximized: restoreBounds !== null || window.isMaximized(), nativeSnap: supportsAcrylic && config.frosted}));
    window.on("unmaximize", () => window.webContents.send("widget:state", {opacity: config.opacity, locked: config.locked, maximized: restoreBounds !== null || window.isMaximized(), nativeSnap: supportsAcrylic && config.frosted}));
    window.on("close", event => {
        clearTimeout(saveTimer);
        saveConfig();
        if (!quitting) {
            event.preventDefault();
            window.hide();
        }
    });
    window.on("closed", () => { win = null; });
    window.webContents.on("before-input-event", (event, input) => {
        if ((input.control || input.meta) && input.key.toLowerCase() === "q") {
            event.preventDefault();
            app.quit();
        }
    });
    void window.loadFile(path.join(app.getAppPath(), "dist", "web", "index.html"));
}