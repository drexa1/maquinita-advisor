import {contextBridge, ipcRenderer} from "electron";
import type {WidgetAPI} from "./types/global";

const widget: WidgetAPI = {
    preferences: () => ipcRenderer.invoke("widget:preferences"),
    update: preferences => ipcRenderer.invoke("widget:update", preferences),
    minimize: () => ipcRenderer.send("widget:control", "minimize"),
    close: () => ipcRenderer.send("widget:control", "close"),
};

contextBridge.exposeInMainWorld("widget", widget);
