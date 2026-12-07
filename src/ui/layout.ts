import { parse } from "smol-toml";
import type { WidgetAPI } from "../types/global";
import { createIcons, Info } from "lucide";

export async function renderLayout(container: HTMLElement) {
    const widget: WidgetAPI | undefined = window.widget;
    const text = widget ? await widget.layout() : await (await fetch(new URL("./api/layout/", document.baseURI))).text();
    const { rows: layout } = parse(text) as {
        rows: {
            weight?: number;
            visible?: number;
            widgets: {
                id: string;
                weight?: number;
                title?: string;
            }[]
        }[]
    };
    const rows = await Promise.all(layout.map(async ({ weight, visible, widgets }) => {
        const row = document.createElement("div");
        row.className = "widget-row";
        row.style.flexGrow = String(weight ?? 1);
        const groups = visible ? pageSizes(widgets.map(widget => widget.weight ?? 100 / visible)) : [];
        const panels = await Promise.all(widgets.map(async ({ id, weight, title }, index) => {
            const panel = document.createElement("section");
            panel.className = "widget-panel";
            if (visible) {
                const width = weight ?? 100 / visible;
                panel.style.flex = `0 0 calc(${width}% - var(--widget-gap) * ${(groups[index] - 1) * width / 100})`;
            } else {
                panel.style.flex = `${weight ?? 1} 1 0`;
            }
            panel.dataset.widget = id;
            panel.setAttribute("aria-label", title ?? id);
            const response = await fetch(new URL(`./views/${id}.html`, document.baseURI));
            if (!response.ok) throw new Error(`Cannot load ${id} widget: ${response.status}`);
            panel.innerHTML = await response.text();
            renderIcons(panel);
            const { default: render } = await import(`./widgets/${id}.ts`);
            render(panel);
            if (title)
                panel.querySelector("h2")!.textContent = title;
            return panel;
        }));
        row.append(...panels);
        if (visible)new WidgetCarousel(row);
        return row;
    }));
    container.replaceChildren(...rows);
}

export function renderIcons(root: HTMLElement) {
    createIcons({ icons: { Info }, root, attrs: { "aria-hidden": "true" } });
}

function pageSizes(weights: number[]) {
    const sizes: number[] = [];
    for (let start = 0; start < weights.length;) {
        let end = start + 1;
        let total = weights[start];
        while (end < weights.length && total + weights[end] <= 100.0001) total += weights[end++];
        sizes.push(...Array(end - start).fill(end - start));
        start = end;
    }
    return sizes;
}

class WidgetCarousel {
    private dragStart = 0;
    private scrollStart = 0;

    constructor(private readonly row: HTMLElement) {
        row.classList.add("widget-carousel");
        row.tabIndex = 0;
        row.setAttribute("role", "region");
        row.setAttribute("aria-label", "Scrollable widgets");
        row.addEventListener("pointerdown", this.startDrag.bind(this));
        row.addEventListener("pointermove", this.drag.bind(this));
        row.addEventListener("pointerup", this.endDrag.bind(this));
        row.addEventListener("lostpointercapture", this.endDrag.bind(this));
        row.addEventListener("keydown", this.keyDown.bind(this));
    }

    private startDrag(event: PointerEvent) {
        if (event.pointerType !== "mouse" || event.button !== 0 ||
            (event.target as Element).closest("button, input, select, textarea, a")) return;
        if (event.clientY >= this.row.getBoundingClientRect().top + this.row.clientHeight) return;
        event.preventDefault();
        this.dragStart = event.clientX;
        this.scrollStart = this.row.scrollLeft;
        this.row.classList.add("dragging");
        this.row.setPointerCapture(event.pointerId);
    }

    private drag(event: PointerEvent) {
        if (this.row.hasPointerCapture(event.pointerId))
            this.row.scrollLeft = this.scrollStart + this.dragStart - event.clientX;
    }

    private endDrag(event: PointerEvent) {
        if (!this.row.classList.contains("dragging")) return;
        this.row.classList.remove("dragging");
        if (this.row.hasPointerCapture(event.pointerId)) this.row.releasePointerCapture(event.pointerId);
    }

    private keyDown(event: KeyboardEvent) {
        if (event.target !== this.row || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        let left = this.row.scrollLeft + (event.key === "ArrowRight" ? this.row.clientWidth : -this.row.clientWidth);
        if (event.key === "Home")
            left = 0;
        else if (event.key === "End")
            left = this.row.scrollWidth;
        this.row.scrollTo({
            left,
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
        });
    }
}