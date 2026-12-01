//noinspection ES6PreferShortImport
import {widgetRenderers} from "./widgets/index.js";

/**
 * Edit this definition to change rows, their height proportions, or widget slots.
 * Every widget in a row receives an equal share of that row's width.
 * Weights 1:2:2 divide the space after controls and gaps into 20%, 40%, 40%.
 * Each widget loads public/views/<name>.html, then runs its TypeScript renderer.
 */
export const layout = [
    { weight: 1, widgets: ["current-wealth", "projected-wealth", "downside", "contribution"] },
    { weight: 2, widgets: ["assets", "forecast", "scenarios"] },
    { weight: 2, widgets: ["market-regimes"] },
] as const;

export async function renderLayout(container: HTMLElement) {
    const rows = await Promise.all(layout.map(async ({weight, widgets}) => {
        const row = document.createElement("div");
        row.className = "widget-row";
        row.style.flexGrow = String(weight);
        const panels = await Promise.all(widgets.map(async id => {
            const panel = document.createElement("section");
            panel.className = "widget-panel";
            panel.dataset.widget = id;
            panel.setAttribute("aria-label", id.replaceAll("-", " "));
            const response = await fetch(new URL(`./public/views/${id}.html`, document.baseURI));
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