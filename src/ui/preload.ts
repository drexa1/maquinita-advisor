import { contextBridge, ipcRenderer } from "electron";
import type { IpcRendererEvent } from "electron";
import type { WidgetAPI, WidgetState } from "../types/global";
import type { AssetsAPI } from "../types/assets";

const widget: WidgetAPI = {
    layout: () => ipcRenderer.invoke("layout:load"),
    state: () => ipcRenderer.invoke("widget:state"),
    control: action => ipcRenderer.invoke("widget:control", action),
    onStateChange: listener => {
        const handler = (_event: IpcRendererEvent, state: WidgetState) => listener(state);
        ipcRenderer.on("widget:state", handler);
        return () => ipcRenderer.removeListener("widget:state", handler);
    },
};

contextBridge.exposeInMainWorld("widget", widget);

const assets: AssetsAPI = {
    load: () => ipcRenderer.invoke("assets:load"),
    reorder: ids => ipcRenderer.invoke("assets:reorder", ids),
    manage: () => ipcRenderer.invoke("assets:manage"),
    onChange: listener => {
        const handler = () => listener();
        ipcRenderer.on("assets:changed", handler);
        return () => ipcRenderer.removeListener("assets:changed", handler);
    },
};

contextBridge.exposeInMainWorld("assets", assets);