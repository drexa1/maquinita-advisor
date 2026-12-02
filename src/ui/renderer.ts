import type {WidgetState, WindowAction} from "../types/global";
import {renderLayout} from "./layout.js";

void renderLayout(document.querySelector<HTMLElement>("#workspace")!).catch(console.error);

const widget = window.widget;
document.body.dataset.desktop = String(Boolean(widget));

const lock = document.querySelector<HTMLButtonElement>("#lock")!;
const maximize = document.querySelector<HTMLButtonElement>("#maximize")!;
const handle = document.querySelector<HTMLElement>(".drag-handle")!;

if (widget) {
    document
        .querySelectorAll<HTMLButtonElement>(".window-actions [data-action]")
        .forEach(button => button.addEventListener("click", async () => renderState(await widget.control(button.dataset.action as WindowAction))));
    widget.onStateChange(renderState);
    void widget.state().then(renderState);
} else {
    for (const name of ["layout", "ui"]) {
        const changes = new EventSource(new URL(`./api/${name}/events`, document.baseURI));
        changes.onmessage = () => location.reload();
    }
}

function renderState(state: WidgetState) {
    document.documentElement.style.setProperty("--panel-opacity", String(state.opacity));
    document.body.dataset.locked = String(state.locked);
    document.body.dataset.maximized = String(state.maximized);
    document.body.dataset.nativeSnap = String(state.nativeSnap);
    lock.setAttribute("aria-pressed", String(state.locked));
    lock.title = state.locked ? "Unlock position" : "Lock position";
    lock.setAttribute("aria-label", lock.title);
    maximize.title = state.maximized ? "Restore" : "Maximize";
    maximize.setAttribute("aria-label", maximize.title);
    handle.title = state.locked ? "Position locked" : state.maximized && !state.nativeSnap ? "Restore to move" : "Drag to move";
}