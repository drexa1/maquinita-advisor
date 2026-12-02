import { contextBridge, ipcRenderer } from "electron";

import type { TrayMenuAPI } from "../types/global";

const trayMenu: TrayMenuAPI = {
    choose: action => ipcRenderer.send("tray-menu:action", action),
};

contextBridge.exposeInMainWorld("trayMenu", trayMenu);