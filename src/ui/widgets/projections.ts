import { assetTypes, type Asset, type AssetsConfig } from "../../types/assets.js";

const returns: Record<Asset["type"], number> = {
    CASH: 0,
    ACC: 0.06,
    DIST: 0.06,
    BONDS: 0.04,
    CRYPTO: 0.03,
    STOCK: 0.06,
    COMM: 0.02,
    PENS: 0.04,
    OTHER: 0
};
const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" });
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
    inflation: number[] = [];
    readonly chart: SVGSVGElement;

    constructor(private readonly container: HTMLElement) {
        this.chart = container.querySelector("[data-projections-chart]")!;
        window.addEventListener("assets-updated", this.update.bind(this));
        window.addEventListener("macro-inflation-updated", event => {
            this.inflation = (event as CustomEvent<number[]>).detail;
            this.resize();
        });
        window.addEventListener("macro-region-selected", () => {
            this.inflation = [];
            this.resize();
        });
        if (window.metrics)
            window.metrics.onChange(this.loadHistory.bind(this));
        else {
            const events = new EventSource(new URL("./api/metrics/events", document.baseURI));
            events.onmessage = this.loadHistory.bind(this);
        }
        new ResizeObserver(this.resize.bind(this)).observe(this.chart);
        window.dispatchEvent(new Event("assets-requested"));
        window.dispatchEvent(new Event("macro-outlook-requested"));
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
        if (!assets.length) {
            this.container.querySelector("[data-projections-total]")!.textContent = this.money(0, this.currency!);
            this.chart.replaceChildren();
            this.container.querySelector("[data-projections-legend]")!.replaceChildren();
            return;
        }
        const rates = assets.map(asset => this.config.exchangeRate.rates[asset.currency] / this.config.exchangeRate.rates[this.currency!]);
        const history = assets.map(asset => historicalBalances(asset, this.prices.get(asset.price_source!) ?? []));
        const factors = inflationFactors(this.inflation);
        const forecasts = assets.map(asset => Array.from({ length: 181 }, (_, month) => balance(asset, month) / factors[month]));
        const forecasted = forecasts.reduce((sum, values, index) => sum + values[180] * rates[index], 0);
        this.container.querySelector("[data-projections-total]")!.textContent = `≈ ${this.money(forecasted, this.currency!)}`;
        const current = assets.reduce((sum, asset, index) => sum + asset.value * rates[index], 0);
        const series = forecasts.map((values, index) => [...Array<null>(60).fill(null), ...values.map(value => value / assets[index].value - 1)]);
        const past = Array.from({ length: 60 }, (_, month) => history.some(values => values[month] === null)
            ? null
            : history.reduce((sum, values, index) => sum + values[month]! * rates[index], 0) / current - 1);
        const total = [...past, 0, ...Array<null>(180).fill(null)];
        const width = Math.max(300, this.chart.clientWidth);
        const height = Math.max(140, this.chart.clientHeight);
        const labels = assets.map((asset, index) => ({ name: asset.name, type: asset.type,
            value: forecasts[index][180], currency: asset.currency, growth: series[index][240]! }));
        const measurement = document.createElement("canvas").getContext("2d")!;
        measurement.font = "600 10px Segoe UI";
        const labelWidth = Math.ceil(Math.max(...labels.map(label => measurement.measureText(`≈ ${this.money(label.value, label.currency)}`).width))) + 12;
        const left = 48;
        const right = width - labelWidth - 15;
        const top = 20;
        const bottom = height - 23;
        const values = [...total, ...series.flat()].filter((value): value is number => value !== null);
        const lower = Math.min(0, ...values);
        const upper = Math.max(.01, ...values);
        const span = upper - lower;
        const minimum = lower - span * .03;
        const maximum = upper + span * .2;
        const step = 10 ** Math.floor(Math.log10(span / 4));
        const tick = Math.ceil(span / 4 / step) * step;
        const now = left + (right - left) / 4;
        this.chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
        this.chart.replaceChildren();
        for (let value = Math.ceil(minimum / tick) * tick; value <= maximum; value += tick) {
            const y = position(value, top, bottom, minimum, maximum);
            this.chart.append(svg("line", { x1: left, x2: right, y1: y, y2: y, class: "projection-grid" }),
                svg("text", { x: left - 7, y: y + 3, "text-anchor": "end", class: "assets-private" }, percent.format(value)));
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
            const group = svg("g", { class: "projection-color", "data-type": asset.type, "data-tooltip": asset.name });
            group.append(svg("path", { d: path(series[index], left, right, top, bottom, minimum, maximum), class: "projection-line" }));
            this.chart.append(group);
        });
        const totalTooltip = this.container.dataset.valuesHidden === "true" ? "Total wealth" : `Total wealth: ${this.money(current, this.currency!)}`;
        this.chart.append(svg("path", { d: path(total, left, right, top, bottom, minimum, maximum), class: "projection-line projection-total", "data-tooltip": totalTooltip }),
            svg("circle", { cx: now, cy: position(0, top, bottom, minimum, maximum), r: 3, class: "projection-total", "data-tooltip": totalTooltip }));
        const groups = new Map<number, typeof labels>();
        for (const label of labels.sort((a, b) => b.growth - a.growth)) {
            const key = Math.round(label.growth * 1e8);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(label);
        }
        for (const items of groups.values()) {
            const y = position(items[0].growth, top, bottom, minimum, maximum);
            items.forEach((item, index) => {
                const labelY = y + (index - (items.length - 1) / 2) * 22;
                const group = svg("g", { class: "projection-color", "data-type": item.type, "data-tooltip": item.name });
                group.append(svg("circle", { cx: right, cy: y, r: 3, fill: "currentColor" }),
                    svg("rect", { x: right + 7, y: labelY - 9, width: labelWidth, height: 18, rx: 3, class: "projection-badge" }),
                    svg("text", { x: right + 13, y: labelY + 3, class: "projection-value assets-private", "data-tooltip": item.name },
                        `≈ ${this.money(item.value, item.currency)}`));
                this.chart.append(group);
            });
        }
        this.container.querySelector<HTMLElement>("h2")!.dataset.tooltip = "Linear change from today. Forecast amounts show today's purchasing power.\nAssumed annual yields: cash 0%, funds/stocks 6%, crypto 3%, bonds/pensions 4%, commodities 2%. Monthly contributions are added at month end.\nInflation follows the latest selected-region Outlook, then eases to a 2% long-run assumption over two years. Without Outlook data, 2% is assumed.";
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

    private money(value: number, currency: string) {
        return `${number.format(value)} ${currency}`;
    }
}

function balance(asset: Asset, months: number) {
    const growth = (1 + returns[asset.type]) ** (1 / 12);
    const factor = growth ** months;
    const contribution = asset.monthly_contribution ?? 0;
    return Math.max(0, asset.value * factor + contribution * (growth === 1 ? months : (factor - 1) / (growth - 1)));
}

function inflationFactors(rates: number[]) {
    const factors = [1];
    for (let month = 1; month <= 180; month++) {
        let rate = rates[month - 1];
        if (rate === undefined) {
            const weight = Math.max(0, 1 - (month - rates.length) / 24);
            rate = .02 + ((rates.at(-1) ?? .02) - .02) * weight;
        }
        factors.push(factors.at(-1)! * (1 + rate) ** (1 / 12));
    }
    return factors;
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

function position(value: number, top: number, bottom: number, minimum: number, maximum: number) {
    return bottom - (value - minimum) / (maximum - minimum) * (bottom - top);
}

function path(values: (number | null)[], left: number, right: number, top: number, bottom: number, minimum: number, maximum: number) {
    return values.map((value, index) => {
        if (value === null)
            return "";
        const command = index && values[index - 1] !== null ? "L" : "M";
        return `${command}${(left + index / (values.length - 1) * (right - left)).toFixed(2)},${position(value, top, bottom, minimum, maximum).toFixed(2)}`;
    }).join(" ");
}

function svg(tag: string, attributes: Record<string, string | number>, text?: string) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    if (text) element.textContent = text;
    return element;
}