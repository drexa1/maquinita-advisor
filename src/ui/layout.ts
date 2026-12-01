import {widgetRenderers} from "./widgets";

/**
 * Edit this definition to change rows, their height proportions, or widget slots.
 * Every widget in a row receives an equal share of that row's width.
 * Weights 1:2:2 divide the space after controls and gaps into 20%, 40%, 40%.
 */
export const layout = [
    { weight: 1, widgets: ["current-wealth", "projected-wealth", "downside", "contribution"] },
    { weight: 2, widgets: ["assets", "forecast", "scenarios"] },
    { weight: 2, widgets: ["market-regimes"] },
] as const;

export function renderLayout(container: HTMLElement) {
    const rows = layout.map(({weight, widgets}) => {
        const row = document.createElement("div");
        row.className = "widget-row";
        row.style.flexGrow = String(weight);
        for (const id of widgets) {
            const panel = document.createElement("section");
            panel.className = "widget-panel";
            panel.dataset.widget = id;
            panel.setAttribute("aria-label", id.replaceAll("-", " "));
            widgetRenderers[id](panel);
            row.append(panel);
        }
        return row;
    });
    container.replaceChildren(...rows);
}