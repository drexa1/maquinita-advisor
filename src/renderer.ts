import type {WidgetState, WindowAction} from "./types/global";

const lock = document.querySelector<HTMLButtonElement>("#lock")!;
const pin = document.querySelector<HTMLButtonElement>("#pin")!;
const maximize = document.querySelector<HTMLButtonElement>("#maximize")!;
const handle = document.querySelector<HTMLElement>(".drag-handle")!;

function renderState(state: WidgetState) {
    document.documentElement.style.setProperty("--panel-opacity", String(state.opacity));
    document.body.dataset.locked = String(state.locked);
    document.body.dataset.maximized = String(state.maximized);
    document.body.dataset.nativeSnap = String(state.nativeSnap);
    lock.setAttribute("aria-pressed", String(state.locked));
    lock.title = state.locked ? "Unlock position" : "Lock position";
    lock.setAttribute("aria-label", lock.title);
    pin.setAttribute("aria-pressed", String(state.pinned));
    maximize.title = state.maximized ? "Restore" : "Maximize";
    maximize.setAttribute("aria-label", maximize.title);
    handle.title = state.locked ? "Position locked" : state.maximized && !state.nativeSnap ? "Restore to move" : "Drag to move";
}

document.querySelectorAll<HTMLButtonElement>("[data-action]").forEach(button => {
    button.addEventListener("click", async () => {
        renderState(await window.widget.control(button.dataset.action as WindowAction));
    });
});

window.widget.onStateChange(renderState);
void window.widget.state().then(renderState);
