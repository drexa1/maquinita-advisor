//noinspection ES6PreferShortImport
import {widgetRenderers} from "./widgets/index.js";

/**
 * Edit this definition to change rows, their height percentages, or widget slots.
 * Widget weights control their horizontal share within each row.
 * Set row weights and each row's widget weights to a total of 100.
 * Each widget loads public/views/<name>.html, then runs its TypeScript renderer.
 */
export const layout = [
    { weight: 60, widgets: [{ id: "assets", weight: 30 }, { id: "forecast", weight: 40 }, { id: "scenarios", weight: 30 }] },
    { weight: 40, widgets: [{ id: "market-regimes", weight: 100 }] },
] as const;

export async function renderLayout(container: HTMLElement) {
    const rows = await Promise.all(layout.map(async ({weight, widgets}) => {
        const row = document.createElement("div");
        row.className = "widget-row";
        row.style.flexGrow = String(weight);
        const panels = await Promise.all(widgets.map(async ({id, weight}) => {
            const panel = document.createElement("section");
            panel.className = "widget-panel";
            panel.style.flexGrow = String(weight);
            panel.dataset.widget = id;
            panel.setAttribute("aria-label", id.replaceAll("-", " "));
            const response = await fetch(new URL(`./views/${id}.html`, document.baseURI));
            if (!response.ok) throw new Error(`Cannot load ${id} widget: ${response.status}`);
            panel.innerHTML = await response.text();
            widgetRenderers[id](panel);
            return panel;
        }));
        row.append(...panels);
        return row;
    }));
    container.replaceChildren(...rows);
}