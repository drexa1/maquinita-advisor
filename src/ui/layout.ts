import { parse } from "smol-toml";
import type { WidgetAPI } from "../types/global";
import { createIcons, Info } from "lucide";

let metricsEvents: EventSource | undefined;

export function onMetricsChange(listener: () => void) {
    if (window.metrics)
        window.metrics.onChange(listener);
    else {
        metricsEvents ??= new EventSource(new URL("./api/metrics/events", document.baseURI));
        metricsEvents.addEventListener("message", listener);
    }
}

export async function renderLayout(container: HTMLElement) {
    const widget: WidgetAPI | undefined = window.widget;
    const text = widget ? await widget.layout() : await (await fetch(new URL("./api/layout/", document.baseURI))).text();
    const { rows: layout } = parse(text) as {
        rows: {
            weight?: number;
            visible?: number;
            widgets: {
                id?: string;
                weight?: number;
                title?: string;
                stack?: {
                    id: string;
                    title?: string;
                }[];
            }[]
        }[]
    };
    const rows = await Promise.all(layout.map(async ({ weight, visible, widgets }) => {
        const row = document.createElement("div");
        row.className = "widget-row";
        row.style.flexGrow = String(weight ?? 1);
        const groups = visible ? pageSizes(widgets.map(widget => widget.weight ?? 100 / visible)) : [];
        const panels = await Promise.all(widgets.map(async ({ id, weight, title, stack }, index) => {
            const panel = document.createElement("section");
            panel.className = "widget-panel";
            if (visible) {
                const width = weight ?? 100 / visible;
                panel.style.flex = `0 0 calc(${width}% - var(--widget-gap) * ${(groups[index] - 1) * width / 100})`;
            } else {
                panel.style.flex = `${weight ?? 1} 1 0`;
            }
            if (stack?.length) {
                const cards = await Promise.all(stack.map(async item => {
                    const card = document.createElement("div");
                    card.className = "deck-card";
                    card.dataset.widget = item.id;
                    await mountWidget(card, item.id, item.title);
                    return { card, label: item.title ?? card.querySelector("h2")?.textContent ?? item.id };
                }));
                new WidgetDeck(panel, cards, title ?? stack.map(item => item.id).join("+"));
            } else {
                if (!id)
                    throw new Error("Layout widget needs an id or a stack");
                panel.dataset.widget = id;
                panel.setAttribute("aria-label", title ?? id);
                await mountWidget(panel, id, title);
            }
            return panel;
        }));
        row.append(...panels);
        if (visible)new WidgetCarousel(row);
        return row;
    }));
    container.replaceChildren(...rows);
}

async function mountWidget(host: HTMLElement, id: string, title?: string) {
    const response = await fetch(new URL(`./views/${id}.html`, document.baseURI));
    if (!response.ok)
        throw new Error(`Cannot load ${id} widget: ${response.status}`);
    host.innerHTML = await response.text();
    renderIcons(host);
    const { default: render } = await import(`./widgets/${id}.ts`);
    render(host);
    if (title) host.querySelector("h2")!.textContent = title;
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

class WidgetDeck {
    private readonly tabs: HTMLButtonElement[] = [];
    private readonly storageKey: string;
    private current = 0;

    constructor(
        panel: HTMLElement,
        private readonly cards: { card: HTMLElement; label: string }[],
        name: string
    ) {
        this.storageKey = `deck:${cards.map(({ card }) => card.dataset.widget).join("+")}`;
        panel.classList.add("widget-deck");
        panel.setAttribute("aria-label", name);
        const switcher = document.createElement("div");
        switcher.className = "deck-switcher";
        switcher.setAttribute("role", "tablist");
        switcher.setAttribute("aria-label", `${name} views`);
        this.cards.forEach(({ label }, index) => {
            const tab = document.createElement("button");
            tab.type = "button";
            tab.className = "deck-tab";
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-label", label);
            const text = document.createElement("span");
            text.textContent = label;
            tab.append(text);
            tab.addEventListener("click", () => this.show(index));
            this.tabs.push(tab);
            switcher.append(tab);
        });
        switcher.addEventListener("keydown", event => this.keyDown(event));
        panel.append(...this.cards.map(({ card }) => card), switcher);
        const saved = Number(localStorage.getItem(this.storageKey));
        this.show(Number.isInteger(saved) && saved >= 0 && saved < cards.length ? saved : 0, false);
    }

    private show(index: number, persist = true) {
        this.current = index;
        this.cards.forEach(({ card }, position) => {
            const active = position === index;
            card.classList.toggle("active", active);
            card.toggleAttribute("inert", !active);
            card.setAttribute("aria-hidden", String(!active));
        });
        this.tabs.forEach((tab, position) => {
            tab.setAttribute("aria-selected", String(position === index));
            tab.tabIndex = position === index ? 0 : -1;
        });
        if (persist) localStorage.setItem(this.storageKey, String(index));
    }

    private keyDown(event: KeyboardEvent) {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (this.current + step + this.cards.length) % this.cards.length;
        this.show(next);
        this.tabs[next].focus();
    }
}