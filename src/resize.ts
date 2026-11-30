import {ipcMain} from "electron";
import type {BrowserWindow, IpcMainEvent, Point, Rectangle} from "electron";
import type {ResizeEdge} from "./types/global";

export function installWindowResize(window: BrowserWindow) {
    let drag: {edge: ResizeEdge; bounds: Rectangle; delta: Point} | undefined;
    const stop = () => { drag = undefined; };
    const listener = (event: IpcMainEvent, phase: string, edge?: ResizeEdge, delta?: Point) => {
        if (window.isDestroyed() || event.sender !== window.webContents) return;
        if (phase === "end") {
            stop();
            return;
        }
        if (!window.isResizable() || window.isMaximized() || window.isFullScreen()) {
            stop();
            return;
        }
        if (phase === "start") {
            if (edge && ["n", "s", "e", "w", "ne", "nw", "se", "sw"].includes(edge)) {
                drag = {edge, bounds: window.getBounds(), delta: {x: 0, y: 0}};
            }
            return;
        }
        if (phase !== "move" || !drag || !delta || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return;
        const dx = Math.round(delta.x);
        const dy = Math.round(delta.y);
        if (dx === drag.delta.x && dy === drag.delta.y) return;
        drag.delta = {x: dx, y: dy};
        const bounds = {...drag.bounds};
        const [minWidth, minHeight] = window.getMinimumSize();
        if (drag.edge.includes("e")) bounds.width = Math.max(1, minWidth, bounds.width + dx);
        if (drag.edge.includes("s")) bounds.height = Math.max(1, minHeight, bounds.height + dy);
        if (drag.edge.includes("w")) {
            bounds.width = Math.max(1, minWidth, bounds.width - dx);
            bounds.x += drag.bounds.width - bounds.width;
        }
        if (drag.edge.includes("n")) {
            bounds.height = Math.max(1, minHeight, bounds.height - dy);
            bounds.y += drag.bounds.height - bounds.height;
        }
        window.setBounds(bounds);
    };
    ipcMain.on("widget:resize", listener);
    window.on("blur", stop);
    window.on("maximize", stop);
    window.on("hide", stop);
    window.once("closed", () => ipcMain.removeListener("widget:resize", listener));
}