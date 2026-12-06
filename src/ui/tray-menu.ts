import { BrowserWindow, Menu, Tray, app, ipcMain, nativeTheme, screen } from "electron";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import type { TrayMenuAction } from "../types/global";

let popup: BrowserWindow | null = null;

export function installTrayMenu(tray: Tray, actions: {
    show: () => void;
    hide: () => void;
    quit: () => void;
}) {
    if (process.platform !== "win32") {
        tray.setContextMenu(Menu.buildFromTemplate([
            { id: "show-widget", label: "Show widget", click: actions.show },
            { id: "hide-widget", label: "Hide widget", click: actions.hide },
            { type: "separator" },
            { id: "quit", label: "Quit", click: actions.quit },
        ]));
        return;
    }
    tray.on("right-click", () => openTrayMenu(tray));
    ipcMain.on("tray-menu:action", (event, action: TrayMenuAction) => {
        if (!popup || event.sender !== popup.webContents) return;
        switch (action) {
            case "show":
                popup.close();
                actions.show();
                break;
            case "hide":
                popup.close();
                actions.hide();
                break;
            case "quit":
                popup.close();
                actions.quit();
                break;
            case "dismiss":
                popup.close();
                break;
        }
    });
    app.on("before-quit", () => popup?.destroy());
}

function openTrayMenu(tray: Tray) {
    if (popup) {
        popup.close();
        return;
    }
    const anchor = tray.getBounds();
    const area = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).workArea;
    const width = 244;
    const height = 141;
    const x = Math.round(Math.max(area.x + 8, Math.min(anchor.x + anchor.width - width, area.x + area.width - width - 8)));
    const y = Math.round(Math.max(area.y + 8, Math.min(
        anchor.y > area.y + area.height / 2 ? anchor.y - height - 8 : anchor.y + anchor.height + 8,
        area.y + area.height - height - 8,
    )));
    const dark = systemDarkMode();
    const acrylic = Number(os.release().split(".")[2]) >= 22621 && !nativeTheme.prefersReducedTransparency && !nativeTheme.shouldUseHighContrastColors;
    let backgroundColor = dark ? "#2c2c2c" : "#f9f9f9";
    if (acrylic)
        backgroundColor = "#00000000";
    const window = new BrowserWindow({
        x, y, width, height,
        title: "Maquinita Advisor menu",
        frame: false,
        transparent: false,
        backgroundColor,
        backgroundMaterial: acrylic ? "acrylic" : undefined,
        accentColor: false,
        roundedCorners: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        type: "toolbar",
        show: false,
        webPreferences: {
            preload: path.join(__dirname, "tray-preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    popup = window;
    let closing = false;
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", event => event.preventDefault());
    window.once("ready-to-show", () => {
        if (closing) return;
        window.setBounds({ x, y, width, height });
        window.show();
        window.focus();
    });
    window.on("blur", () => window.close());
    window.on("close", () => {
        closing = true;
    });
    window.on("closed", () => {
        if (popup === window) popup = null;
    });
    void window.loadFile(path.join(app.getAppPath(), "dist", "web", "public", "views", "tray-menu.html"), {
        query: {
            theme: dark ? "dark" : "light"
        }
    }).catch(error => {
        if (!closing && !window.isDestroyed()) {
            console.error("Cannot open tray menu:", error);
            window.destroy();
        }
    });
}

function systemDarkMode() {
    try {
        const settings = execFileSync("reg.exe", [
            "query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
            "/v", "SystemUsesLightTheme",
        ], { encoding: "utf8", windowsHide: true });
        const value = /SystemUsesLightTheme\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(settings);
        if (value) return parseInt(value[1], 16) === 0;
    } catch {
    }
    return nativeTheme.shouldUseDarkColorsForSystemIntegratedUI;
}