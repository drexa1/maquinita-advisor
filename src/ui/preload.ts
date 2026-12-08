import { contextBridge, ipcRenderer } from "electron";

import type { IpcRendererEvent } from "electron";
import type { WidgetAPI, WidgetState } from "../types/global";
import type { AssetsAPI } from "../types/assets";
import type { Region } from "../types/macro-regime";

const widget: WidgetAPI = {
    layout: () => ipcRenderer.invoke("layout:load"),
    scenarios: () => ipcRenderer.invoke("scenarios:load"),
    state: () => ipcRenderer.invoke("widget:state"),
    control: action => ipcRenderer.invoke("widget:control", action),
    // noinspection JSUnusedGlobalSymbols
    onScenariosChange: listener => {
        const handler = () => listener();
        ipcRenderer.on("scenarios:changed", handler);
        return () => ipcRenderer.removeListener("scenarios:changed", handler);
    },
    // noinspection JSUnusedGlobalSymbols
    onStateChange: listener => {
        const handler = (_event: IpcRendererEvent, state: WidgetState) => listener(state);
        ipcRenderer.on("widget:state", handler);
        return () => ipcRenderer.removeListener("widget:state", handler);
    },
};

contextBridge.exposeInMainWorld("platform", process.platform);
contextBridge.exposeInMainWorld("widget", widget);

const assets: AssetsAPI = {
    list: () => ipcRenderer.invoke("assets:list"),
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

contextBridge.exposeInMainWorld("metrics", {
    list: () => ipcRenderer.invoke("metrics:list"),
    status: () => ipcRenderer.invoke("metrics:status"),
    series: (series: string, from?: string, to?: string, asOf?: string) => ipcRenderer.invoke("metrics:series", series, from, to, asOf),
    onChange: (listener: (series: string[]) => void) => {
        const handler = (_event: IpcRendererEvent, series: string[]) => listener(series);
        ipcRenderer.on("metrics:changed", handler);
        return () => ipcRenderer.removeListener("metrics:changed", handler);
    },
    categories: (region?: Region) => ipcRenderer.invoke("metrics:categories", region),
    macroRadar: (region?: Region) => ipcRenderer.invoke("metrics:macro-radar", region),
    macroOutlook: (model?: string, lookAhead?: number, region?: Region) => ipcRenderer.invoke("metrics:macro-outlook", model, lookAhead, region),
    narratives: () => ipcRenderer.invoke("metrics:narratives"),
    evidenceTape: (limit?: number, region?: Region) => ipcRenderer.invoke("metrics:evidence-tape", limit, region)
});