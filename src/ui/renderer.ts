import type { WidgetState, WindowAction } from "../types/global";
import { renderLayout } from "./layout.js";

void renderLayout(document.querySelector<HTMLElement>("#workspace")!).catch(console.error);

const widget = window.widget;
document.body.dataset.desktop = String(Boolean(widget));
document.body.dataset.platform = window.platform ?? "web";

const lock = document.querySelector<HTMLButtonElement>("#lock")!;
const maximize = document.querySelector<HTMLButtonElement>("#maximize")!;
const handle = document.querySelector<HTMLElement>(".drag-handle")!;
const tooltip = document.querySelector<HTMLElement>("#tooltip")!;

document.addEventListener("pointerover", showTooltip);
document.addEventListener("focusin", showTooltip);
document.addEventListener("pointerout", hideTooltip);
document.addEventListener("focusout", hideTooltip);
document.addEventListener("click", hideTooltip);
document.addEventListener("dragstart", hideTooltip);
document.addEventListener("scroll", hideTooltip, true);
window.addEventListener("blur", hideTooltip);
window.addEventListener("resize", hideTooltip);
document.addEventListener("keydown", event => {
    if (event.key === "Escape") hideTooltip();
});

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
    lock.dataset.tooltip = state.locked ? "Unlock position" : "Lock position";
    lock.setAttribute("aria-label", lock.dataset.tooltip);
    maximize.dataset.tooltip = state.maximized ? "Restore" : "Maximize";
    maximize.setAttribute("aria-label", maximize.dataset.tooltip);
    if (state.locked)
        handle.dataset.tooltip = "Position locked";
    else if (state.maximized && !state.nativeSnap)
        handle.dataset.tooltip = "Restore to move";
    else
        handle.dataset.tooltip = "Drag to move";
    handle.setAttribute("aria-label", handle.dataset.tooltip);
}

function showTooltip(event: Event) {
    const target = (event.target as Element).closest<HTMLElement>("[data-tooltip]");
    if (!target) return;
    hideTooltip();
    tooltip.textContent = target.dataset.tooltip!;
    const content = target.querySelector<HTMLTemplateElement>("template[data-tooltip-content]");
    if (content) tooltip.replaceChildren(content.content.cloneNode(true));
    tooltip.classList.toggle("tooltip-details", Boolean(content) || target.dataset.tooltip!.includes("\n"));
    tooltip.hidden = false;
    target.setAttribute("aria-describedby", tooltip.id);
    const rect = target.getBoundingClientRect();
    tooltip.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - tooltip.offsetWidth - 8))}px`;
    const top = rect.bottom + tooltip.offsetHeight + 14 < innerHeight ? rect.bottom + 6 : rect.top - tooltip.offsetHeight - 6;
    tooltip.style.top = `${Math.max(8, Math.min(top, innerHeight - tooltip.offsetHeight - 8))}px`;
}

function hideTooltip() {
    tooltip.hidden = true;
    document.querySelector("[aria-describedby='tooltip']")?.removeAttribute("aria-describedby");
}