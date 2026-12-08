import { assetTypes, type Asset, type AssetsConfig } from "../../types/assets.js";

import type { Window } from "../../types/global.js";
import type { ScenarioHypothesis } from "../../types/scenarios.js";

const returns: Record<Asset["type"], number> = {
    CASH: 0,
    ACC: 0.06,
    DIST: 0.06,
    BONDS: 0.04,
    CRYPTO: 0.03,
    STOCK: 0.06,
    COMM: 0.02,
    PENS: 0.04,
    RS: 0.03,
    OTHER: 0
};
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new ProjectionsWidget(container);
}

// noinspection JSUnusedLocalSymbols
class ProjectionsWidget {
    config!: AssetsConfig;
    currency?: string;
    disabled: string[] = [];
    prices = new Map<string, Awaited<ReturnType<Window["metrics"]["series"]>>>();
    sources?: string;
    request = 0;
    inflation: number[] = [];
    contributions: Record<string, number> = {};
    hypotheses: ScenarioHypothesis[] = [];
    chart: SVGSVGElement;
    ready = false;
    revealStart?: number;

    constructor(private readonly container: HTMLElement) {
        this.chart = container.querySelector("[data-projections-chart]")!;
        window.addEventListener("assets-updated", this.update.bind(this));
        window.addEventListener("scenarios-updated", event => {
            const { contributions, hypotheses } = (event as CustomEvent<{
                contributions: Record<string, number>; hypotheses: ScenarioHypothesis[];
            }>).detail;
            this.contributions = contributions;
            this.hypotheses = hypotheses;
            this.resize();
        });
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
        window.dispatchEvent(new Event("scenarios-requested"));
    }

    private update(event: Event) {
        const { config, currency, disabled, hidden } = (event as CustomEvent<{
            config: AssetsConfig; currency: string; disabled: string[]; hidden: boolean;
        }>).detail;
        this.config = config;
        this.currency = currency;
        this.disabled = disabled;
        this.container.dataset.valuesHidden = String(hidden);
        this.resize();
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
        if (!this.ready) {
            this.ready = true;
            this.revealStart = performance.now();
            this.container.querySelector(".projections-widget")!.setAttribute("aria-busy", "false");
        }
        this.draw();
    }

    private resize() {
        if (this.config && this.ready) this.draw();
        else this.skeleton();
    }

    private skeleton() {
        const { width, height, top, bottom } = this.frame();
        const currency = this.currency ?? "EUR";
        const left = Math.ceil(this.measure(this.money(1000000, currency))) + 12;
        const right = width - Math.ceil(this.measure(`≈ ${this.money(1000000, currency)}`, "projection-value")) - 27;
        this.chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
        this.chart.replaceChildren();
        for (let step = 1; step <= 5; step++) {
            const y = bottom - step / 5 * (bottom - top);
            this.chart.append(svg("line", { x1: left, x2: right, y1: y, y2: y, class: "projection-grid" }));
        }
        this.axis(left, right, height);
        this.chart.append(svg("line", { x1: left + (right - left) / 4, x2: left + (right - left) / 4, y1: 0, y2: bottom, class: "projection-now" }));
    }

    private measure(text: string, className?: string) {
        const element = svg("text", className ? { class: className } : {}, text) as SVGTextElement;
        this.chart.append(element);
        const width = element.getComputedTextLength();
        element.remove();
        return width;
    }

    private frame() {
        const width = Math.max(300, this.chart.clientWidth);
        const height = Math.max(140, this.chart.clientHeight);
        return { width, height, top: 20, bottom: height - 23 };
    }

    private axis(left: number, right: number, height: number) {
        const year = new Date().getFullYear();
        for (let offset = -5; offset <= 15; offset += 5) {
            const x = left + (offset + 5) / 20 * (right - left);
            this.chart.append(svg("text", { x, y: height - 5, "text-anchor": offset === 15 ? "end" : "middle" }, String(year + offset)));
        }
    }

    private draw() {
        const assets = this.config.assets.filter(asset => !this.disabled.includes(asset.id));
        if (!assets.length) {
            this.container.querySelector("[data-projections-current]")!.textContent = this.money(0, this.currency!);
            this.container.querySelector("[data-projections-total]")!.textContent = this.money(0, this.currency!);
            this.skeleton();
            this.container.querySelector("[data-projections-legend]")!.replaceChildren();
            return;
        }
        const elapsed = performance.now() - (this.revealStart ?? 0);
        if (elapsed < 3500) {
            this.chart.dataset.reveal = "true";
            this.chart.style.setProperty("--reveal-elapsed", `${-elapsed}ms`);
        } else {
            delete this.chart.dataset.reveal;
        }
        const rates = assets.map(asset => this.config.exchangeRate.rates[asset.currency] / this.config.exchangeRate.rates[this.currency!]);
        const history = assets.map(asset => historicalBalances(asset, this.prices.get(asset.price_source!) ?? []));
        const projected = assets.map(asset => ({ ...asset, monthly_contribution: this.contributions[asset.id] ?? asset.monthly_contribution }));
        const factors = inflationFactors(this.inflation, this.hypotheses);
        const forecasts = projected.map(asset => forecastBalances(asset, this.hypotheses).map((value, month) => value / factors[month]));
        const forecasted = forecasts.reduce((sum, values, index) => sum + values[180] * rates[index], 0);
        this.container.querySelector("[data-projections-total]")!.textContent = `≈ ${this.money(forecasted, this.currency!)}`;
        const current = assets.reduce((sum, asset, index) => sum + asset.value * rates[index], 0);
        this.container.querySelector("[data-projections-current]")!.textContent = this.money(current, this.currency!);
        const series = forecasts.map((values, index) => [...Array<null>(60).fill(null), ...values.map(value => current + (value - assets[index].value) * rates[index])]);
        const ranges = projected.map((asset, index) => [-.01, .01].map(spread => [...Array<null>(60).fill(null),
            ...forecastBalances(asset, this.hypotheses, spread).map((value, month) => current + (value / factors[month] - asset.value) * rates[index])
        ]));
        const past = Array.from({ length: 60 }, (_, month) => history.some(values => values[month] === null)
            ? null
            : history.reduce((sum, values, index) => sum + values[month]! * rates[index], 0));
        const total = [...past, current, ...Array<null>(180).fill(null)];
        const lead = past.some(value => value !== null) ? 600 : 0;
        const { width, height, top, bottom } = this.frame();
        const labels = assets.map((asset, index) => ({ name: asset.name, type: asset.type,
            value: forecasts[index][180], currency: asset.currency, level: series[index][240]! }));
        const labelWidth = Math.ceil(Math.max(...labels.map(label => this.measure(`≈ ${this.money(label.value, label.currency)}`, "projection-value")))) + 12;
        const values = [...total, ...series.flat(), ...ranges.flat(2)].filter((value): value is number => value !== null);
        const lower = Math.min(...values);
        const upper = Math.max(...values);
        const span = upper - lower;
        const step = 10 ** Math.floor(Math.log10(span / 6));
        const tick = Math.ceil(span / 6 / step) * step;
        const minimum = Math.floor((lower - span * .08) / tick) * tick;
        const maximum = Math.ceil(upper / tick) * tick;
        const left = Math.ceil(Math.max(...[minimum, maximum].map(value => this.measure(this.money(value, this.currency!))))) + 12;
        const right = width - labelWidth - 15;
        const now = left + (right - left) / 4;
        this.chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
        this.chart.replaceChildren();
        for (let value = minimum + tick; value <= maximum; value += tick) {
            const y = position(value, top, bottom, minimum, maximum);
            this.chart.append(svg("line", { x1: left, x2: right, y1: y, y2: y, class: "projection-grid" }),
                svg("text", { x: left - 7, y: y + 3, "text-anchor": "end", class: "assets-private projection-fade" }, this.money(value, this.currency!)));
        }
        this.axis(left, right, height);
        this.chart.append(svg("line", { x1: now, x2: now, y1: 0, y2: bottom, class: "projection-now" }));
        const bands = new Set<string>();
        assets.forEach((asset, index) => {
            const upper = path(ranges[index][1], left, right, top, bottom, minimum, maximum, true).trim();
            const lower = path([...ranges[index][0]].reverse(), right, left, top, bottom, minimum, maximum, true).trim().replace(/^M/, "L");
            const area = `${upper} ${lower} Z`;
            if (bands.has(area)) return;
            bands.add(area);
            this.chart.append(svg("path", { d: area, class: "projection-band projection-color projection-fade", "data-type": asset.type, style: `--reveal-delay: ${lead + 500}ms` }));
        });
        assets.forEach((asset, index) => {
            const group = svg("g", { class: "projection-color", "data-type": asset.type, "data-tooltip": asset.name });
            group.append(svg("path", { d: path(series[index], left, right, top, bottom, minimum, maximum, true), class: "projection-line",
                pathLength: 1, style: `--reveal-delay: ${lead + index * 60}ms` }));
            this.chart.append(group);
        });
        const totalTooltip = this.container.dataset.valuesHidden === "true" ? "Total wealth" : `Total wealth: ${this.money(current, this.currency!)}`;
        this.chart.append(svg("path", { d: path(total, left, right, top, bottom, minimum, maximum), class: "projection-line projection-total", "data-tooltip": totalTooltip, pathLength: 1, style: `--reveal-duration: ${lead}ms` }),
            svg("circle", { cx: now, cy: position(current, top, bottom, minimum, maximum), r: 3, class: "projection-total projection-fade", "data-tooltip": totalTooltip, style: `--reveal-delay: ${Math.max(0, lead - 150)}ms` }));
        labels.sort((a, b) => b.level - a.level);
        const labelYs: number[] = [];
        for (const label of labels) {
            labelYs.push(Math.max(position(label.level, top, bottom, minimum, maximum), (labelYs.at(-1) ?? top - 13) + 22));
        }
        for (let index = labelYs.length - 1; index >= 0; index--) {
            labelYs[index] = Math.min(labelYs[index], (labelYs[index + 1] ?? bottom + 13) - 22);
        }
        labels.forEach((item, index) => {
            const y = position(item.level, top, bottom, minimum, maximum);
            const labelY = labelYs[index];
            const group = svg("g", { class: "projection-color projection-fade", "data-type": item.type, "data-tooltip": item.name, style: `--reveal-delay: ${lead + 1100}ms` });
            group.append(svg("circle", { cx: right, cy: y, r: 3, fill: "currentColor" }),
                svg("rect", { x: right + 7, y: labelY - 9, width: labelWidth, height: 18, rx: 3, class: "projection-badge" }),
                svg("text", { x: right + 13, y: labelY + 3, class: "projection-value assets-private", "data-tooltip": item.name },
                    `≈ ${this.money(item.value, item.currency)}`));
            this.chart.append(group);
        });
        this.container.querySelector<HTMLElement>("h2")!.dataset.tooltip = "Each branch shows current total wealth plus that asset's projected change. The axis and totals use the selected currency; asset badges use their original currencies. Forecast amounts show today's purchasing power.\nAssumed annual yields: cash 0%, funds/stocks 6%, crypto/real estate 3%, bonds/pensions 4%, commodities 2%. Monthly contributions are added at month end. Shading varies these yields by ±1 percentage point; it is an illustrative range.\nInflation follows the latest selected-region Outlook, then eases to a 2% long-run assumption over two years. Without Outlook data, 2% is assumed.";
        const legend = this.container.querySelector("[data-projections-legend]")!;
        legend.replaceChildren();
        for (const type of [...assetTypes].sort((a, b) => returns[b] - returns[a])) {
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

function forecastBalances(asset: Asset, hypotheses: ScenarioHypothesis[], spread = 0) {
    const values = [asset.value];
    for (let month = 1; month <= 180; month++) {
        let annualYield = returns[asset.type] + spread;
        let shock = 1;
        let destroyed = false;
        for (const hypothesis of hypotheses) {
            if (month <= (hypothesis.duration_months ?? 36))
                annualYield += (hypothesis.return_shifts?.[asset.type] ?? 0) + (hypothesis.asset_return_shifts?.[asset.id] ?? 0);
            const loss = hypothesis.shocks?.[asset.type] ?? 0;
            const duration = hypothesis.shock_months ?? 12;
            if (loss === -1 && month >= duration) {
                destroyed = true;
                continue;
            }
            if (month <= duration)
                shock *= (1 + loss * month / duration) / (1 + loss * (month - 1) / duration);
        }
        if (asset.type === "CASH") annualYield = Math.max(0, annualYield);
        values.push(destroyed ? 0 : Math.max(0, values.at(-1)! * (1 + annualYield) ** (1 / 12) * shock + (asset.monthly_contribution ?? 0)));
    }
    return values;
}

function inflationFactors(rates: number[], hypotheses: ScenarioHypothesis[] = []) {
    const factors = [1];
    for (let month = 1; month <= 180; month++) {
        let rate = rates[month - 1];
        if (rate === undefined) {
            const weight = Math.max(0, 1 - (month - rates.length) / 24);
            rate = .02 + ((rates.at(-1) ?? .02) - .02) * weight;
        }
        for (const hypothesis of hypotheses)
            if (month <= (hypothesis.duration_months ?? 36)) rate += hypothesis.inflation_shift ?? 0;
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

function path(values: (number | null)[], left: number, right: number, top: number, bottom: number, minimum: number, maximum: number, smooth = false) {
    return values.map((value, index) => {
        if (value === null)
            return "";
        const x = left + index / (values.length - 1) * (right - left);
        const point = `${x.toFixed(2)},${position(value, top, bottom, minimum, maximum).toFixed(2)}`;
        if (!index || values[index - 1] === null) return `M${point}`;
        if (!smooth)
            return `L${point}`;
        const start = values[index - 1]!;
        const before = values[index - 2] ?? start;
        const after = values[index + 1] ?? value;
        const low = Math.min(start, value);
        const high = Math.max(start, value);
        const first = Math.max(low, Math.min(high, start + (value - before) / 6));
        const last = Math.max(low, Math.min(high, value - (after - start) / 6));
        const width = (right - left) / (values.length - 1);
        return `C${(x - width * 2 / 3).toFixed(2)},${position(first, top, bottom, minimum, maximum).toFixed(2)} `
            + `${(x - width / 3).toFixed(2)},${position(last, top, bottom, minimum, maximum).toFixed(2)} ${point}`;
    }).join(" ");
}

function svg(tag: string, attributes: Record<string, string | number>, text?: string) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    if (text) element.textContent = text;
    return element;
}