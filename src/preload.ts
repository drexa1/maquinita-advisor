import {contextBridge, ipcRenderer} from "electron";
import type {IpcRendererEvent} from "electron";
import type {WidgetAPI, WidgetState} from "./types/global";

const widget: WidgetAPI = {
    resize: (phase, edge, delta) => ipcRenderer.send("widget:resize", phase, edge, delta),
    state: () => ipcRenderer.invoke("widget:state"),
    control: action => ipcRenderer.invoke("widget:control", action),
    onStateChange: listener => {
        const handler = (_event: IpcRendererEvent, state: WidgetState) => listener(state);
        ipcRenderer.on("widget:state", handler);
        return () => ipcRenderer.removeListener("widget:state", handler);
    },
};

contextBridge.exposeInMainWorld("widget", widget);