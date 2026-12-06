import type { Asset, AssetsConfig } from "../../types/assets.js";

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
const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0 });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new ProjectionsWidget(container);
}

class ProjectionsWidget {
    private config!: AssetsConfig;
    private currency = "";
    private disabled: string[] = [];
    private readonly chart: SVGSVGElement;

    constructor(private readonly container: HTMLElement) {
        this.chart = container.querySelector("[data-projections-chart]")!;
        window.addEventListener("assets-updated", this.update.bind(this));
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
    }

    private resize() {
        if (this.config) this.draw();
    }

    private draw() {
        const assets = this.config.assets.filter(asset => !this.disabled.includes(asset.id));
        const series = assets.map(asset => Array.from({ length: 181 }, (_, month) =>
            balance(asset, month - 60) * this.config.exchangeRate.rates[asset.currency] / this.config.exchangeRate.rates[this.currency]));
        const total = Array.from({ length: 181 }, (_, month) => series.reduce((sum, values) => sum + values[month], 0));
        const width = Math.max(300, this.chart.clientWidth);
        const height = Math.max(140, this.chart.clientHeight);
        const left = 48;
        const right = width - 12;
        const top = 27;
        const bottom = height - 23;
        const ceiling = Math.max(1, ...total) * 1.12;
        const step = 10 ** Math.floor(Math.log10(ceiling / 4));
        const tick = Math.ceil(ceiling / 4 / step) * step;
        const maximum = tick * 4;
        const now = left + (right - left) / 3;
        this.chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
        this.chart.replaceChildren();
        this.chart.append(svg("title", {}, "Five years of estimated history and ten years of projected wealth"));
        for (let index = 0; index <= 4; index++) {
            const y = bottom - (bottom - top) * index / 4;
            this.chart.append(svg("line", { x1: left, x2: right, y1: y, y2: y, class: "projection-grid" }),
                svg("text", { x: left - 7, y: y + 3, "text-anchor": "end" }, compact.format(tick * index)));
        }
        const year = new Date().getFullYear();
        for (let offset = -5; offset <= 10; offset++) {
            if (width < 480 && offset % 5 !== 0 || width >= 480 && offset % 2 !== 0 && offset !== -5) continue;
            const x = left + (offset + 5) / 15 * (right - left);
            this.chart.append(svg("text", { x, y: height - 5, "text-anchor": offset === 10 ? "end" : "middle" }, String(year + offset)));
        }
        this.chart.append(svg("text", { x: left, y: 13 }, "Estimated history"),
            svg("text", { x: now + 9, y: 13 }, "Forecasted"),
            svg("line", { x1: now, x2: now, y1: top - 7, y2: bottom, class: "projection-now" }),
            svg("text", { x: now, y: bottom + 13, "text-anchor": "middle", class: "projection-actual" }, "Actual"));
        assets.forEach((asset, index) => {
            const group = svg("g", { class: "projection-color", "data-type": asset.type });
            group.append(svg("title", {}, `${asset.name}: ${this.money(series[index][60])} today → ${this.money(series[index][180])} in 10 years`),
                svg("path", { d: path(series[index], left, top, right, bottom, maximum), class: "projection-line" }));
            this.chart.append(group);
        });
        this.chart.append(svg("path", { d: path(total, left, top, right, bottom, maximum), class: "projection-line projection-total" }),
            svg("circle", { cx: now, cy: bottom - total[60] / maximum * (bottom - top), r: 3, class: "projection-total" }));
        this.container.querySelector("[data-projections-current]")!.textContent = this.money(total[60]);
        this.container.querySelector("[data-projections-future]")!.textContent = this.money(total[180]);
        const monthly = assets.reduce((sum, asset) => sum + (asset.monthly_contribution ?? 0)
            * this.config.exchangeRate.rates[asset.currency] / this.config.exchangeRate.rates[this.currency], 0);
        this.container.querySelector("[data-projections-monthly]")!.textContent = `+${this.money(monthly)} / month`;
        this.container.querySelector("[data-projections-legend]")!.replaceChildren(...assets.map(this.legend.bind(this)));
        this.container.querySelector("[data-projections-status]")!.textContent = assets.length
            ? "5-year estimate · 10-year forecast" : "Include assets to see their projection";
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
        item.dataset.tooltip = `${asset.name} · ${percent.format(returns[asset.type])} assumed annual growth\nMonthly contribution: ${number.format(asset.monthly_contribution ?? 0)} ${asset.currency}, added at month end`;
        item.tabIndex = 0;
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

function path(values: number[], left: number, top: number, right: number, bottom: number, maximum: number) {
    return values.map((value, index) => `${index ? "L" : "M"}${(left + index / 180 * (right - left)).toFixed(2)},${(bottom - value / maximum * (bottom - top)).toFixed(2)}`).join(" ");
}

function svg(tag: string, attributes: Record<string, string | number>, text?: string) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    if (text) element.textContent = text;
    return element;
}