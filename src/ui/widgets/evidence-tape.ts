import type { Window } from "../../types/global.js";
import type { Region } from "../../types/macro-regime.js";

type Item = Awaited<ReturnType<Window["metrics"]["evidenceTape"]>>[number];

const LIMIT = 80;
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const day = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new EvidenceTapeWidget(container);
}

// noinspection JSUnusedLocalSymbols
class EvidenceTapeWidget {
    request = 0;
    region: Region = (window.localStorage.getItem("macro.region")?.toLowerCase() as Region | null) ?? "us";
    readonly rows: HTMLElement;

    constructor(private readonly container: HTMLElement) {
        window.addEventListener("macro-region-selected", event => {
            this.region = (event as CustomEvent<Region>).detail;
            void this.load();
        });
        this.rows = container.querySelector("[data-tape-rows]")!;
        const scroll = container.querySelector<HTMLElement>("[data-tape-scroll]")!;
        let scrollTimer: ReturnType<typeof setTimeout> | undefined;
        const showScrollbar = () => {
            scroll.setAttribute("data-scrolling", "true");
            clearTimeout(scrollTimer);
            scrollTimer = setTimeout(() => scroll.removeAttribute("data-scrolling"), 800);
        };
        scroll.addEventListener("scroll", showScrollbar);
        scroll.addEventListener("wheel", showScrollbar, { passive: true });
        if (window.metrics) window.metrics.onChange(() => { void this.load(); });
        else {
            const events = new EventSource(new URL("./api/metrics/events", document.baseURI));
            events.onmessage = () => { void this.load(); };
        }
        void this.load();
    }

    private async load() {
        try {
            const request = ++this.request;
            const url = new URL("./api/metrics/evidence-tape", document.baseURI);
            url.searchParams.set("limit", String(LIMIT));
            url.searchParams.set("region", this.region);
            const items = window.metrics ? await window.metrics.evidenceTape(LIMIT, this.region)
                : await (await fetch(url)).json() as Item[];
            if (request !== this.request) return;
            this.rows.replaceChildren(...items.map(item => this.row(item)));
            this.container.querySelector<HTMLElement>("[data-tape-empty]")!.hidden = items.length > 0;
            const latest = items[0];
            this.container.querySelector("[data-tape-summary]")!.textContent = latest ? `latest ${this.stamp(latest.published)} UTC` : "";
        } catch (error) {
            console.error("Evidence tape:", error);
            this.container.querySelector("[data-tape-empty]")!.textContent = "Evidence unavailable";
        }
    }

    private row(item: Item) {
        const row = document.createElement("tr");
        const cell = (className: string, ...children: (Node | string)[]) => {
            const element = document.createElement("td");
            element.className = className;
            element.append(...children);
            row.append(element);
            return element;
        };
        cell("tape-time", this.stamp(item.published));
        const badge = document.createElement("span");
        badge.className = "tape-badge";
        badge.textContent = item.channel;
        cell("tape-channel", badge);
        const link = document.createElement("a");
        link.href = item.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = item.title;
        link.dataset.tooltip = [item.title, item.summary].filter(Boolean).join("\n\n");
        cell("tape-claim", link);
        const novelty = cell("tape-novelty", item.novelty === null ? "\u2014" : item.novelty.toFixed(2));
        novelty.dataset.high = String((item.novelty ?? 0) >= 0.7);
        const feature = cell("tape-feature", item.featureChannel ?? "\u2014");
        feature.dataset.empty = String(item.featureChannel === null);
        return row;
    }

    private stamp(published: string) {
        const date = new Date(published);
        return Date.now() - date.getTime() < 86400000 ? time.format(date) : `${day.format(date)} ${time.format(date)}`;
    }
}