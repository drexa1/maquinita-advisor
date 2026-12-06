import { assetTypes, type Asset, type AssetsConfig } from "../../types/assets.js";

const returns: Record<Asset["type"], number> = {
    CASH: 0.02,
    ACC: 0.07,
    DIST: 0.07,
    BONDS: 0.04,
    CRYPTO: 0,
    STOCK: 0.07,
    COMM: 0.02,
    PENS: 0.04,
    OTHER: 0
};
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new ProjectionsWidget(container);
}

class ProjectionsWidget {
    config!: AssetsConfig;
    currency?: string;
    disabled: string[] = [];
    prices = new Map<string, Awaited<ReturnType<Window["metrics"]["series"]>>>();
    sources?: string;
    request = 0;
    readonly chart: SVGSVGElement;

    constructor(private readonly container: HTMLElement) {
        this.chart = container.querySelector("[data-projections-chart]")!;
        window.addEventListener("assets-updated", this.update.bind(this));
        if (window.metrics)
            window.metrics.onChange(this.loadHistory.bind(this));
        else {
            const events = new EventSource(new URL("./api/metrics/events", document.baseURI));
            events.onmessage = this.loadHistory.bind(this);
        }
        new ResizeObserver(this.resize.bind(this)).observe(this.chart);
        window.dispatchEvent(new Event("assets-requested"));
    }

    private update(event: Event) {
        const { config, currency, disabled, hidden } = (event as CustomEvent<{
            config: AssetsConfig; currency: string; disabled: string[]; hidden: boolean;
        }>).detail;
        this.config = config;
        this.currency = currency;
        this.disabled = disabled;
        this.container.dataset.valuesHidden = String(hidden);
        this.draw();
        const sources = config.assets.map(asset => asset.price_source).join(",");
        if (sources !== this.sources) {
            this.sources = sources;
            void this.loadHistory();
        }
    }

    private async loadHistory() {
        if (!this.config) return;
        const request = ++this.request;
        this.chart.setAttribute("aria-busy", "true");
        const sources = [...new Set(this.config.assets.flatMap(asset => asset.price_source ? [asset.price_source] : []))];
        const results = await Promise.allSettled(sources.map(readPrices));
        if (request !== this.request) return;
        results.forEach((result, index) => {
            if (result.status === "fulfilled") this.prices.set(sources[index], result.value);
            else console.error(`Prices ${sources[index]}:`, result.reason);
        });
        this.chart.setAttribute("aria-busy", "false");
        this.draw();
    }

    private resize() {
        if (this.config) this.draw();
    }

    private draw() {
        const assets = this.config.assets.filter(asset => !this.disabled.includes(asset.id));
        const series = assets.map(this.trajectory.bind(this));
        const total = Array.from({ length: 241 }, (_, month) => series.some(values => values[month] === null)
            ? null
            : series.reduce((sum, values) => sum + values[month]!, 0));
        const width = Math.max(300, this.chart.clientWidth);
        const height = Math.max(140, this.chart.clientHeight);
        const labels = [...assets.map((asset, index) => ({ name: asset.name, type: asset.type, value: series[index][240]! })),
            { name: "Total wealth", type: undefined, value: total[240]! }];
        const measurement = document.createElement("canvas").getContext("2d")!;
        measurement.font = "600 10px Segoe UI";
        const labelWidth = Math.ceil(Math.max(...labels.map(label => measurement.measureText(`≈ ${this.money(label.value)}`).width))) + 12;
        const left = 48;
        const right = width - labelWidth - 15;
        const top = 20;
        const bottom = height - 23;
        const ceiling = Math.max(1, ...total.map(value => value ?? 0)) * 1.04;
        const step = 10 ** Math.floor(Math.log10(ceiling / 4));
        const maximum = Math.ceil(ceiling / step) * step;
        const threshold = Math.min(maximum, ...labels.filter(label => label.value > 0).map(label => label.value)) / 2;
        const values = [...new Set([0, ...labels.map(label => label.value), maximum])].sort((a, b) => a - b);
        const levels = values.map(value => Math.log1p(value / threshold));
        const gaps = values.slice(1, -1).map((value, index) => {
            const gap = Math.sqrt(Math.log1p((value - values[index]) / threshold));
            return Math.max(1, Math.min(2, gap)) * (value === total[240] ? 2 : 1);
        });
        const span = gaps.reduce((sum, gap) => sum + gap, 0);
        let distance = 0;
        const positions = [bottom - 10, ...gaps.map(gap => {
            distance += gap;
            return bottom - 10 - distance / span * (bottom - top - 26);
        }), top];
        const now = left + (right - left) / 4;
        this.chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
        this.chart.replaceChildren();
        this.chart.append(svg("title", {}, "Nonlinear value scale. Historical market prices applied to reconstructed holdings, and fifteen years of projected wealth"));
        for (const [index, value] of values.entries()) {
            const y = positions[index];
            this.chart.append(svg("line", { x1: left, x2: right, y1: y, y2: y, class: "projection-grid" }),
                svg("text", { x: left - 7, y: y + 3, "text-anchor": "end", class: "assets-private" }, compact.format(value)));
        }
        const year = new Date().getFullYear();
        for (let offset = -5; offset <= 15; offset += 5) {
            const x = left + (offset + 5) / 20 * (right - left);
            this.chart.append(svg("text", { x, y: height - 5, "text-anchor": offset === 15 ? "end" : "middle" }, String(year + offset)));
        }
        this.chart.append(svg("text", { x: now - 10, y: 10, "text-anchor": "end" }, "Actual"),
            svg("text", { x: width - 8, y: 10, "text-anchor": "end" }, "Forecasted"),
            svg("line", { x1: now, x2: now, y1: top - 7, y2: bottom, class: "projection-now" }));
        assets.forEach((asset, index) => {
            const group = svg("g", { class: "projection-color", "data-type": asset.type });
            group.append(svg("title", {}, asset.name),
                svg("path", { d: path(series[index], left, right, levels, positions, threshold), class: "projection-line" }));
            this.chart.append(group);
        });
        this.chart.append(svg("path", { d: path(total, left, right, levels, positions, threshold), class: "projection-line projection-total" }),
            svg("circle", { cx: now, cy: position(total[60]!, levels, positions, threshold), r: 3, class: "projection-total" }));
        labels.sort((a, b) => b.value - a.value);
        labels.forEach(label => {
            const y = position(label.value, levels, positions, threshold);
            const group = svg("g", { class: "projection-color" });
            if (label.type) group.setAttribute("data-type", label.type);
            else group.classList.add("projection-total");
            group.append(svg("title", {}, label.name),
                svg("circle", { cx: right, cy: y, r: 3, fill: "currentColor" }),
                svg("rect", { x: right + 7, y: y - 9, width: labelWidth, height: 18, rx: 3, class: "projection-badge" }),
                svg("text", { x: right + 13, y: y + 3, class: "projection-value assets-private" }, `≈ ${this.money(label.value)}`));
            this.chart.append(group);
        });
        const legend = this.container.querySelector("[data-projections-legend]")!;
        legend.replaceChildren();
        for (const type of assetTypes) {
            if (type === "DIST") continue;
            const group = assets.filter(asset => asset.type === type || type === "ACC" && asset.type === "DIST");
            if (!group.length) continue;
            const row = document.createElement("div");
            row.className = "projection-legend-row";
            row.append(...group.map(this.legend.bind(this)));
            legend.append(row);
        }
    }

    private trajectory(asset: Asset) {
        const prices = asset.price_source ? this.prices.get(asset.price_source) : undefined;
        const history = historicalBalances(asset, prices ?? []);
        return [...history, ...Array.from({ length: 181 }, (_, month) => balance(asset, month))]
            .map(value => value === null ? null : value * this.config.exchangeRate.rates[asset.currency] / this.config.exchangeRate.rates[this.currency!]);
    }

    private legend(asset: Asset) {
        const item = document.createElement("span");
        item.className = "projection-legend-item";
        const swatch = document.createElement("i");
        swatch.className = "projection-color";
        swatch.dataset.type = asset.type;
        const label = document.createElement("span");
        label.textContent = asset.name;
        item.append(swatch, label);
        return item;
    }

    private money(value: number) {
        return `${number.format(value)} ${this.currency}`;
    }
}

function balance(asset: Asset, months: number) {
    const growth = (1 + returns[asset.type]) ** (1 / 12);
    const factor = growth ** months;
    const contribution = asset.monthly_contribution ?? 0;
    return Math.max(0, asset.value * factor + contribution * (growth === 1 ? months : (factor - 1) / (growth - 1)));
}

function historicalBalances(asset: Asset, prices: Awaited<ReturnType<Window["metrics"]["series"]>>) {
    const values: (number | null)[] = Array(60).fill(null);
    let value = asset.value;
    let next = prices.at(-1)?.value;
    const today = new Date();
    for (let month = 59; month >= 0; month--) {
        const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + month - 59, 0)).toISOString().slice(0, 10);
        const price = prices.filter(point => point.date <= date && point.value !== undefined).at(-1)?.value;
        if (asset.type !== "CASH" && (price == null || next == null)) break;
        value = Math.max(0, value - (asset.monthly_contribution ?? 0));
        if (asset.type !== "CASH") value *= price! / next!;
        values[month] = value;
        next = price;
    }
    return values;
}

async function readPrices(id: string): Promise<Awaited<ReturnType<Window["metrics"]["series"]>>> {
    if (window.metrics)
        return window.metrics.series(id);
    const response = await fetch(new URL(`./api/metrics/series/${encodeURIComponent(id)}`, document.baseURI));
    if (!response.ok)
        throw new Error(`HTTP ${response.status}`);
    return response.json();
}

function interpolate(value: number, domain: number[], range: number[]) {
    const index = Math.max(1, domain.findIndex(level => level >= value));
    const width = domain[index] - domain[index - 1];
    const fraction = (value - domain[index - 1]) / width;
    const slope = (range[index] - range[index - 1]) / width;
    let before = slope;
    let after = slope;
    if (index > 1) before = (range[index - 1] - range[index - 2]) / (domain[index - 1] - domain[index - 2]);
    if (index < domain.length - 1) after = (range[index + 1] - range[index]) / (domain[index + 1] - domain[index]);
    const first = 2 * before * slope / (before + slope);
    const last = 2 * slope * after / (slope + after);
    return (2 * fraction ** 3 - 3 * fraction ** 2 + 1) * range[index - 1]
        + (fraction ** 3 - 2 * fraction ** 2 + fraction) * width * first
        + (-2 * fraction ** 3 + 3 * fraction ** 2) * range[index]
        + (fraction ** 3 - fraction ** 2) * width * last;
}

function position(value: number, levels: number[], positions: number[], threshold: number) {
    return interpolate(Math.log1p(value / threshold), levels, positions);
}

function path(values: (number | null)[], left: number, right: number, levels: number[], positions: number[], threshold: number) {
    return values.map((value, index) => {
        if (value === null)
            return "";
        const command = index && values[index - 1] !== null ? "L" : "M";
        return `${command}${(left + index / (values.length - 1) * (right - left)).toFixed(2)},${position(value, levels, positions, threshold).toFixed(2)}`;
    }).join(" ");
}

function svg(tag: string, attributes: Record<string, string | number>, text?: string) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    if (text) element.textContent = text;
    return element;
}