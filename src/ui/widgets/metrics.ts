import type { Window } from "../../types/global.js";
import type { Region } from "../../types/macro-regime.js";

const labels: Record<string, string> = {
    "growth": "Growth",
    "inflation": "Inflation",
    "rates-policy": "Rates & policy",
    "credit-stress": "Credit & stress",
    "volatility": "Volatility",
    "trend-price": "Trend & price",
    "breadth": "Breadth",
    "sentiment": "Sentiment"
};
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const SVG = "http://www.w3.org/2000/svg";

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new MetricsWidget(container);
}

// noinspection JSUnusedLocalSymbols
class MetricsWidget {
    region: Region = (window.localStorage.getItem("macro.region")?.toLowerCase() as Region | null) ?? "us";
    request = 0;
    readonly grid: HTMLElement;

    constructor(private readonly container: HTMLElement) {
        this.grid = container.querySelector("[data-metrics-grid]")!;
        const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-metrics-region]")];
        for (const button of buttons) {
            button.setAttribute("aria-pressed", String(button.dataset.metricsRegion === this.region));
            button.addEventListener("click", () => {
                this.region = button.dataset.metricsRegion as Region;
                window.localStorage.setItem("macro.region", this.region);
                for (const item of buttons) item.setAttribute("aria-pressed", String(item === button));
                window.dispatchEvent(new CustomEvent("macro-region-selected", { detail: this.region }));
                void this.load();
            });
        }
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
            const url = new URL("./api/metrics/categories", document.baseURI);
            url.searchParams.set("region", this.region);
            const readings = window.metrics ? await window.metrics.categories(this.region)
                : await (await fetch(url)).json() as Awaited<ReturnType<Window["metrics"]["categories"]>>;
            if (request !== this.request) return;
            this.grid.replaceChildren(...readings.map(reading => this.cell(reading)));
        } catch (error) {
            console.error("Metrics:", error);
        }
    }

    private cell(reading: Awaited<ReturnType<Window["metrics"]["categories"]>>[number]) {
        const { category, points, series, fuse, unit } = reading;
        const latest = points.at(-1);
        const cell = document.createElement("div");
        cell.className = "metric";
        cell.dataset.empty = String(!latest);
        const text = document.createElement("div");
        text.className = "metric-text";
        const name = document.createElement("span");
        name.className = "metric-name";
        name.textContent = labels[category] ?? category;
        const value = document.createElement("strong");
        value.className = "metric-value";
        value.textContent = latest ? this.format(latest.value, unit, fuse === "zscore") : "\u2014";
        text.append(name, value);
        const chart = document.createElementNS(SVG, "svg");
        chart.classList.add("metric-chart");
        chart.setAttribute("viewBox", "0 0 100 32");
        chart.setAttribute("preserveAspectRatio", "none");
        chart.setAttribute("aria-hidden", "true");
        if (latest) {
            const values = points.map(point => point.value);
            const low = Math.min(...values, ...(fuse === "zscore" ? [0] : []));
            const high = Math.max(...values, ...(fuse === "zscore" ? [0] : []));
            const range = high - low || 1;
            const y = (value: number) => 30 - (value - low) / range * 28;
            if (fuse === "zscore") {
                const zero = document.createElementNS(SVG, "line");
                zero.setAttribute("x1", "0");
                zero.setAttribute("x2", "100");
                zero.setAttribute("y1", String(y(0)));
                zero.setAttribute("y2", String(y(0)));
                chart.append(zero);
            }
            const line = document.createElementNS(SVG, "polyline");
            line.setAttribute("points", points.map((point, index) =>
                `${points.length > 1 ? index / (points.length - 1) * 100 : 100},${y(point.value).toFixed(2)}`).join(" "));
            chart.append(line);
        }
        cell.append(text, chart);
        cell.append(this.tooltip(labels[category] ?? category, series, fuse, latest?.date, cell));
        return cell;
    }

    private format(value: number, unit: string, signed: boolean) {
        const text = value.toFixed(signed ? 1 : 2);
        return `${signed && value > 0 ? "+" : ""}${text}${unit}`;
    }

    private tooltip(label: string, series: { name: string; transform?: string; invert?: boolean }[], fuse: string | undefined, date: string | undefined, cell: HTMLElement) {
        const template = document.createElement("template");
        template.dataset.tooltipContent = "";
        const header = document.createElement("div");
        header.className = "metric-tooltip-header";
        const title = document.createElement("strong");
        title.textContent = label;
        header.append(title);
        const month = document.createElement("span");
        month.textContent = `[${date ? monthFormat.format(new Date(`${date}-01`)) : "no data"}]`;
        header.append(month);
        const divider = document.createElement("hr");
        const list = document.createElement("div");
        const method = !series.length ? undefined : fuse === "zscore" ? "Average of the series (each standardised):"
            : fuse === "mean" ? "Average of the series:" : "Single series:";
        const lines = series.length ? series.map(item => `\u2022 ${item.name}${[item.transform === "yoy" ? "year on year" : "", item.invert ? "inverted" : ""]
            .filter(Boolean).map(note => `, ${note}`).join("")}`) : ["No series configured yet"];
        list.textContent = [...method ? [method] : [], ...lines].join("\n");
        template.content.append(header, divider, list);
        cell.dataset.tooltip = `${label}: ${lines.join(", ")}`;
        return template;
    }
}
