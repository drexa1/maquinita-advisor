import type { Window } from "../../types/global.js";

type Narrative = Awaited<ReturnType<Window["metrics"]["narratives"]>>;

const SVG = "http://www.w3.org/2000/svg";
const COLORS = ["--narrative-1", "--narrative-2", "--narrative-3", "--narrative-4", "--narrative-5", "--narrative-6", "--narrative-7", "--narrative-8"];
const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0 });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new NarrativesWidget(container);
}

// noinspection JSUnusedLocalSymbols
class NarrativesWidget {
    data?: Narrative;
    request = 0;
    readonly chart: SVGSVGElement;

    constructor(private readonly container: HTMLElement) {
        this.chart = container.querySelector("[data-narratives-chart]")!;
        new ResizeObserver(() => this.draw()).observe(this.chart);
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
            const data = window.metrics
                ? await window.metrics.narratives()
                : await (await fetch(new URL("./api/metrics/narratives", document.baseURI))).json() as Narrative;
            if (request !== this.request) return;
            this.data = data;
            this.container.querySelector<HTMLElement>("h2")!.dataset.tooltip = `Titles and summaries from ${data.sources} news and policy feeds are embedded locally with a multilingual model. Near-duplicates merge into one event, and events are grouped into narratives.\nBubble size is the share of articles, and a line joins each narrative to its most similar neighbour.\nThese are derived text features, not verified news.`;
            this.container.querySelector("[data-narratives-summary]")!.textContent = data.articles
                ? `${data.articles} articles \u2192 ${data.events} events`
                : "";
            this.container.querySelector("[data-narratives-note]")!.textContent = data.clusters.length
                ? ""
                : data.events < data.needed ? `Collecting stories: ${data.events} of ${data.needed} events` : "";
            this.draw();
        } catch (error) {
            console.error("Narratives:", error);
            this.container.querySelector("[data-narratives-note]")!.textContent = "Narratives unavailable";
        }
    }

    private draw() {
        const width = this.chart.clientWidth;
        const height = this.chart.clientHeight;
        this.chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
        this.chart.replaceChildren();
        const clusters = this.data?.clusters ?? [];
        if (!clusters.length || width < 40 || height < 40) return;
        const largest = Math.max(...clusters.map(cluster => cluster.share));
        const maximum = Math.min(height * 0.2, width * 0.09);
        const minimum = Math.min(maximum * 0.5, 14);
        const inset = { top: 18, right: 8, bottom: 8, left: 18 };
        const bubbles = clusters.map(cluster => ({
            cluster, radius: minimum + (maximum - minimum) * Math.sqrt(cluster.share / largest),
            x: inset.left + maximum + cluster.x * (width - inset.left - inset.right - 2 * maximum),
            y: inset.top + maximum + cluster.y * (height - inset.top - inset.bottom - 2 * maximum)
        }));
        for (let round = 0; round < 120; round++) {
            for (const first of bubbles) for (const second of bubbles) {
                if (first === second) continue;
                const dx = second.x - first.x;
                const dy = second.y - first.y;
                const gap = Math.hypot(dx, dy) || 0.01;
                const overlap = first.radius + second.radius + 6 - gap;
                if (overlap <= 0) continue;
                first.x -= dx / gap * overlap / 2;
                first.y -= dy / gap * overlap / 2;
                second.x += dx / gap * overlap / 2;
                second.y += dy / gap * overlap / 2;
            }
            for (const bubble of bubbles) {
                bubble.x = Math.max(inset.left + bubble.radius, Math.min(width - inset.right - bubble.radius, bubble.x));
                bubble.y = Math.max(inset.top + bubble.radius, Math.min(height - inset.bottom - bubble.radius, bubble.y));
            }
        }
        for (const [from, to] of this.data!.edges) {
            const line = document.createElementNS(SVG, "line");
            line.setAttribute("class", "narrative-edge");
            line.setAttribute("x1", String(bubbles[from].x));
            line.setAttribute("y1", String(bubbles[from].y));
            line.setAttribute("x2", String(bubbles[to].x));
            line.setAttribute("y2", String(bubbles[to].y));
            this.chart.append(line);
        }
        bubbles.forEach(({ cluster, radius, x, y }, index) => {
            const group = document.createElementNS(SVG, "g");
            group.setAttribute("class", "narrative");
            group.style.setProperty("--narrative-color", `var(${COLORS[index % COLORS.length]})`);
            group.dataset.tooltip = [
                `${cluster.label}`,
                `${percent.format(cluster.share)} of articles \u00b7 ${cluster.events} events \u00b7 novelty ${cluster.novelty.toFixed(2)}`,
                ...cluster.headlines.map(headline => `\u2022 ${headline.title} (${headline.channel})`)
            ].join("\n");
            const circle = document.createElementNS(SVG, "circle");
            circle.setAttribute("class", "narrative-bubble");
            circle.setAttribute("cx", String(x));
            circle.setAttribute("cy", String(y));
            circle.setAttribute("r", String(radius));
            group.append(circle);
            const dots = Math.min(cluster.events, 14);
            for (let dot = 0; dot < dots; dot++) {
                const distance = radius * 0.78 * Math.sqrt((dot + 0.5) / dots);
                const angle = dot * 2.399963;
                const point = document.createElementNS(SVG, "circle");
                point.setAttribute("class", "narrative-dot");
                point.setAttribute("cx", String(x + Math.cos(angle) * distance));
                point.setAttribute("cy", String(y + Math.sin(angle) * distance));
                point.setAttribute("r", "1.6");
                group.append(point);
            }
            const label = document.createElementNS(SVG, "text");
            label.setAttribute("class", "narrative-label");
            label.setAttribute("x", String(x));
            label.setAttribute("y", String(y - radius - 5));
            label.setAttribute("text-anchor", "middle");
            label.textContent = cluster.label;
            const share = document.createElementNS(SVG, "text");
            share.setAttribute("class", "narrative-share");
            share.setAttribute("x", String(x));
            share.setAttribute("y", String(y + 3));
            share.setAttribute("text-anchor", "middle");
            share.textContent = percent.format(cluster.share);
            group.append(label, share);
            this.chart.append(group);
        });
    }
}