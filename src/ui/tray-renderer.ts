import type { TrayMenuAction } from "../types/global";

document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";

const items = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-action]"));
items.forEach(item => item.addEventListener("click", () => window.trayMenu.choose(item.dataset.action as TrayMenuAction)));

document.addEventListener("keydown", event => {
    if (event.key === "Escape") window.trayMenu.choose("dismiss");
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (document.activeElement instanceof HTMLButtonElement) document.activeElement.click();
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        moveFocus(event.key === "ArrowDown" ? 1 : -1);
    }
    if (event.key === "Home") items[0].focus();
    if (event.key === "End") items[items.length - 1].focus();
    if (event.key === "Tab") {
        event.preventDefault();
        moveFocus(event.shiftKey ? -1 : 1);
    }
});

function moveFocus(direction: number) {
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = (current + direction + items.length) % items.length;
    if (current < 0)
        next = direction > 0 ? 0 : items.length - 1;
    items[next].focus();
}