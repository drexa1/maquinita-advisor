import { parse } from "smol-toml";
import type { WidgetAPI } from "../types/global";
//noinspection ES6PreferShortImport
import { widgetRenderers } from "./widgets/index.js";

export async function renderLayout(container: HTMLElement) {
    const widget: WidgetAPI | undefined = window.widget;
    const text = widget ? await widget.layout() : await (await fetch(new URL("./api/layout/", document.baseURI))).text();
    const { rows: layout } = parse(text) as {
        rows: {
            weight?: number;
            widgets: {
                id: keyof typeof widgetRenderers;
                weight?: number
            }[]
        }[]
    };
    const rows = await Promise.all(layout.map(async ({ weight, widgets }) => {
        const row = document.createElement("div");
        row.className = "widget-row";
        row.style.flexGrow = String(weight ?? 1);
        const panels = await Promise.all(widgets.map(async ({ id, weight }) => {
            const panel = document.createElement("section");
            panel.className = "widget-panel";
            panel.style.flexGrow = String(weight ?? 1);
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