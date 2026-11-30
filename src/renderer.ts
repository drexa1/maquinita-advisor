import type {WidgetState, WindowAction, ResizeEdge} from "./types/global";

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

for (const edge of ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as ResizeEdge[]) {
    const grip = document.createElement("div");
    grip.className = "resize-grip";
    grip.dataset.edge = edge;
    grip.setAttribute("aria-hidden", "true");
    let pointer: number | undefined;
    let startX = 0;
    let startY = 0;
    const stop = () => {
        if (pointer === undefined) return;
        pointer = undefined;
        window.widget.resize("end");
    };
    grip.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        event.preventDefault();
        pointer = event.pointerId;
        startX = event.screenX;
        startY = event.screenY;
        grip.setPointerCapture(pointer);
        window.widget.resize("start", edge);
    });
    grip.addEventListener("pointermove", event => {
        if (pointer === event.pointerId) window.widget.resize("move", undefined, {x: event.screenX - startX, y: event.screenY - startY});
    });
    grip.addEventListener("pointerup", event => {
        if (pointer === event.pointerId) window.widget.resize("move", undefined, {x: event.screenX - startX, y: event.screenY - startY});
        stop();
    });
    grip.addEventListener("pointercancel", stop);
    grip.addEventListener("lostpointercapture", stop);
    document.body.append(grip);
}

window.widget.onStateChange(renderState);
void window.widget.state().then(renderState);
