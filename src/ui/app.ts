import { BrowserWindow, Menu, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, screen, shell, powerMonitor } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse, stringify } from "smol-toml";
import { installTrayMenu } from "./tray-menu";
import { keepAcrylicActive } from "./acrylic";
import { getWindowBounds, positionWindowInPixels } from "./position";
import { listAssets, loadAssets, reorderAssets } from "./data/assets";
import { watchConfig } from "./config";
import { IngestionService } from "../ingestion/ingestion";

import type { Point, Rectangle } from "electron";
import type { WidgetConfig, WindowAction } from "../types/global";
import type { Region } from "../types/macro-regime";

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let config: WidgetConfig;
let configText: string | undefined;
let position: Point | undefined;
let restoreBounds: Rectangle | null = null;
let saveTimer: ReturnType<typeof setTimeout>;
const templatePath = path.join(app.getAppPath(), "public", "config", "ui.toml");
const configPath = app.isPackaged ? path.join(app.getPath("userData"), "ui.toml") : templatePath;
const assetsTemplate = path.join(app.getAppPath(), "public", "config", "assets.toml");
const assetsPath = app.isPackaged ? path.join(app.getPath("userData"), "assets.toml") : assetsTemplate;
const layoutTemplate = path.join(app.getAppPath(), "public", "config", "layout.toml");
const layoutPath = app.isPackaged ? path.join(app.getPath("userData"), "layout.toml") : layoutTemplate;
const scenariosTemplate = path.join(app.getAppPath(), "public", "config", "scenarios.toml");
const scenariosPath = app.isPackaged ? path.join(app.getPath("userData"), "scenarios.toml") : scenariosTemplate;
const nativeMaximize = process.platform === "linux" && Boolean(process.env.WAYLAND_DISPLAY);
const supportsAcrylic = process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621;

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on("second-instance", showWidget);
    app.on("before-quit", () => {
        quitting = true;
    });
    app.on("will-quit", () => tray?.destroy());
    app.whenReady().then(() => {
        const database = app.isPackaged
            ? path.join(app.getPath("userData"), "db", "db.sqlite")
            : path.join(app.getAppPath(), "db", "db.sqlite");
        const logs = app.isPackaged
            ? path.join(app.getPath("userData"), "logs")
            : path.join(app.getAppPath(), "logs");
        const models = app.isPackaged
            ? path.join(app.getPath("userData"), "models")
            : path.join(app.getAppPath(), "models");
        const backend = new IngestionService(database, true, logs, models);
        backend.onChange(series => win?.webContents.send("metrics:changed", series));
        ipcMain.handle("metrics:list", () => backend.list());
        ipcMain.handle("metrics:status", () => backend.status());
        ipcMain.handle("metrics:series", (_event, series: string, from?: string, to?: string, asOf?: string) => backend.series(series, from, to, asOf));
        ipcMain.handle("metrics:categories", (_event, region?: Region) => backend.categories(region));
        ipcMain.handle("metrics:evidence-tape", (_event, limit?: number, region?: Region) => backend.evidenceTape(limit, region));
        ipcMain.handle("metrics:narratives", () => backend.narratives());
        ipcMain.handle("metrics:macro-radar", (_event, region?: Region) => backend.macroRadar(region));
        ipcMain.handle("metrics:macro-outlook", (_event, model?: string, lookAhead?: number, region?: Region) => backend.macroOutlook(model, lookAhead, region));
        powerMonitor.on("resume", () => void backend.sync().catch(error => console.error("Ingestion:", error)));
        app.once("will-quit", () => void backend.close());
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
        if (!fs.existsSync(layoutPath))
            fs.copyFileSync(layoutTemplate, layoutPath);
        if (!fs.existsSync(scenariosPath))
            fs.copyFileSync(scenariosTemplate, scenariosPath);
        const stopWatchingAssets = watchConfig(assetsPath, () => win?.webContents.send("assets:changed"));
        app.once("will-quit", stopWatchingAssets);
        app.once("will-quit", watchConfig(layoutPath, () => win?.webContents.reload()));
        app.once("will-quit", watchConfig(scenariosPath, () => win?.webContents.send("scenarios:changed")));
        app.once("will-quit", watchConfig(configPath, reloadConfig));
        ipcMain.handle("layout:load", () => fs.readFileSync(layoutPath, "utf8"));
        ipcMain.handle("scenarios:load", () => fs.readFileSync(scenariosPath, "utf8"));
        ipcMain.handle("assets:list", () => listAssets(assetsPath));
        ipcMain.handle("assets:load", () => loadAssets(assetsPath));
        ipcMain.handle("assets:reorder", (_event, ids: string[]) => reorderAssets(assetsPath, ids));
        ipcMain.handle("assets:manage", async () => {
            const error = await shell.openPath(assetsPath);
            if (error) throw new Error(error);
        });
        ipcMain.handle("widget:state", () => ({
            opacity: config.opacity,
            locked: config.locked,
            maximized: restoreBounds !== null || Boolean(win?.isMaximized()),
            nativeSnap: supportsAcrylic && config.frosted
        }));
        ipcMain.handle("widget:control", (event, action: WindowAction) => {
            if (!win || event.sender !== win.webContents) return {
                opacity: config.opacity,
                locked: config.locked,
                maximized: restoreBounds !== null || Boolean(win?.isMaximized()),
                nativeSnap: supportsAcrylic && config.frosted
            };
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
                    return {
                    opacity: config.opacity,
                    locked: config.locked,
                    maximized: restoreBounds !== null || Boolean(win?.isMaximized()),
                    nativeSnap: supportsAcrylic && config.frosted
                };
            }
            saveConfig();
            const state = {
                opacity: config.opacity,
                locked: config.locked,
                maximized: restoreBounds !== null || Boolean(win?.isMaximized()),
                nativeSnap: supportsAcrylic && config.frosted
            };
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
        fs.mkdirSync(path.dirname(configPath), { recursive: true });
        fs.copyFileSync(templatePath, configPath);
    }
    const text = fs.readFileSync(configPath, "utf8");
    const { x, y, ...settings } = parse(text).window as unknown as WidgetConfig & Partial<Point>;
    configText = text;
    config = settings;
    position = typeof x === "number" && typeof y === "number" ? {
        x,
        y
    } : undefined;
}

function saveConfig() {
    if (!win || win.isDestroyed()) return;
    const { x, y, width, height } = restoreBounds ?? win.getNormalBounds();
    if (!config.locked) {
        config.width = width;
        config.height = height;
    }
    try {
        configText = stringify({
            window: {
                ...config,
                x,
                y
            }
        }).trimEnd();
        fs.writeFileSync(configPath, configText);
    } catch (error) {
        console.warn("Could not save widget configuration:", error);
    }
}

function reloadConfig() {
    if (fs.readFileSync(configPath, "utf8") === configText) return;
    try {
        loadConfig();
        clearTimeout(saveTimer);
        const previous = win;
        restoreBounds = null;
        createWindow();
        previous?.destroy();
    } catch (error) {
        console.warn("Could not reload ui.toml:", error);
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
    let filename = "tray.png";
    if (process.platform === "win32") filename = "tray.ico";
    else if (process.platform === "darwin") filename = "trayMac.png";
    const icon = nativeImage.createFromPath(path.join(directory, filename));
    tray = new Tray(icon);
    tray.setToolTip("Maquinita Advisor");
    installTrayMenu(tray, {
        show: showWidget,
        hide: () => win?.hide(),
        quit: () => app.quit()
    });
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
        restoreBounds = getWindowBounds(area, {
            ...config,
            alignment: "manual"
        }, current);
        win.setBounds(area);
    }
    win.setMovable(!config.locked && restoreBounds === null && !win.isMaximized());
    win.setResizable(!config.locked && ((supportsAcrylic && config.frosted) || (restoreBounds === null && !win.isMaximized())));
    win.webContents.send("widget:state", {
        opacity: config.opacity,
        locked: config.locked,
        maximized: restoreBounds !== null || win.isMaximized(),
        nativeSnap: supportsAcrylic && config.frosted
    });
}

function createWindow() {
    const display = position
        ? screen.getDisplayMatching({
        ...position,
        width: config.width,
        height: config.height
    })
        : screen.getPrimaryDisplay();
    const bounds = getWindowBounds(display.workArea, config, position);
    const nativeSnap = supportsAcrylic && config.frosted;
    const window = new BrowserWindow({
        ...bounds,
        title: "Maquinita Advisor",
        frame: false,
        titleBarStyle: process.platform === "darwin" ? "hidden" : undefined,
        trafficLightPosition: { x: 14, y: 16 },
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
    if (nativeSnap)
        keepAcrylicActive(window, config.opacity);
    window.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//.test(url))
            void shell.openExternal(url);
        return { action: "deny" };
    });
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
    window.on("maximize", () => window.webContents.send("widget:state", {
        opacity: config.opacity,
        locked: config.locked,
        maximized: restoreBounds !== null || window.isMaximized(),
        nativeSnap: supportsAcrylic && config.frosted
    }));
    window.on("unmaximize", () => window.webContents.send("widget:state", {
        opacity: config.opacity,
        locked: config.locked,
        maximized: restoreBounds !== null || window.isMaximized(),
        nativeSnap: supportsAcrylic && config.frosted
    }));
    window.on("close", event => {
        clearTimeout(saveTimer);
        saveConfig();
        if (!quitting) {
            event.preventDefault();
            window.hide();
        }
    });
    window.on("closed", () => {
        if (win === window) win = null;
    });
    window.webContents.on("before-input-event", (event, input) => {
        if ((input.control || input.meta) && input.key.toLowerCase() === "q") {
            event.preventDefault();
            app.quit();
        }
    });
    void window.loadFile(path.join(app.getAppPath(), "dist", "web", "index.html"));
}