import type { Window } from "../../types/global.js";

const regimes: Record<string, string> = {
    Goldilocks: "var(--macro-goldilocks)",
    Reflation: "var(--macro-reflation)",
    Stagflation: "var(--macro-stagflation)",
    Slowdown: "var(--macro-slowdown)"
};
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const TRAIL_MONTHS = 24;
const explanations: Record<string, string> = {
    Goldilocks: "Traditionally: rising growth, falling inflation. Expansion paired with cooling prices. Stocks, especially growth, technology and consumer discretionary, often benefit from improving earnings and less pressure from interest rates. Commodities can lag as inflation cools.",
    Reflation: "Traditionally: rising growth, rising inflation. Strong or accelerating activity with picking-up inflation. Commodities, cyclicals, financials and real assets often benefit from stronger demand and pricing. Fixed income can face pressure if inflation pushes interest rates higher.",
    Stagflation: "Traditionally: falling growth, rising inflation. Slowing or contracting activity alongside sticky or rising prices. Weak earnings and inflation can hurt both stocks and nominal bonds. Cash, defensive sectors, selected commodities and precious metals may offer relative shelter.",
    Slowdown: "Traditionally: falling growth, falling inflation. Weakening activity and easing price pressures. High-quality government bonds and long-duration fixed income often benefit as interest rates fall. Cyclicals and commodities tend to lag as demand and earnings weaken."
};
const sourceNames: Record<string, string> = {
    "us.gdp_nowcast": "Atlanta Fed GDPNow estimate",
    "us.gdp_growth_monthly": "BBK monthly GDP estimate",
    "us.gdp_level": "BEA released GDP",
    "us.pce_nowcast": "Cleveland Fed PCE estimate",
    "us.pce_index": "BEA released PCE, 3-month annualised"
};

export default function render(container: HTMLElement) {
    new MacroRadarWidget(container);
}

class MacroRadarWidget {
    private points: Awaited<ReturnType<Window["metrics"]["macroRadar"]>> = [];
    private cursor = 0;
    private frame = 0;
    private started: number | undefined;
    private plot = { x: 315, y: 139, width: 264, height: 118 };
    private readonly slider: HTMLInputElement;
    private readonly play: HTMLButtonElement;

    constructor(private readonly container: HTMLElement) {
        this.slider = container.querySelector("[data-macro-time]")!;
        this.play = container.querySelector("[data-macro-play]")!;
        this.slider.addEventListener("input", () => this.seek());
        this.play.addEventListener("click", () => this.toggle());
        const mask = container.querySelector("[data-macro-mask]")!;
        mask.id = `macro-mask-${crypto.randomUUID()}`;
        container.querySelector("[data-macro-drawing]")!.setAttribute("mask", `url(#${mask.id})`);
        new ResizeObserver(() => this.resize()).observe(container.querySelector(".macro-chart")!);
        if (window.metrics) window.metrics.onChange(() => { void this.load(); });
        else {
            const events = new EventSource(new URL("./api/metrics/events", document.baseURI));
            events.onmessage = () => { void this.load(); };
        }
        void this.load();
    }

    private async load() {
        try {
            const following = !this.points.length || this.cursor >= this.points.length - 1;
            const selected = this.points[Math.floor(this.cursor)]?.date;
            const points = window.metrics ? await window.metrics.macroRadar()
                : await (await fetch(new URL("./api/metrics/macro-radar", document.baseURI))).json() as typeof this.points;
            this.pause();
            this.points = points;
            this.play.disabled = this.slider.disabled = points.length === 0;
            if (!points.length) {
                this.container.querySelector("[data-macro-regime]")!.textContent = "Waiting for macro data";
                this.container.querySelector<HTMLElement>("[data-macro-info]")!.hidden = true;
                this.container.dataset.current = "false";
                return;
            }
            this.cursor = following ? points.length - 1 : Math.max(0, points.findIndex(point => point.date.slice(0, 7) === selected?.slice(0, 7)));
            this.slider.max = String(points.length - 1);
            this.container.querySelector("[data-macro-strip]")!.innerHTML = points.map(point =>
                `<span style="background:${regimes[point.regime]}"></span>`).join("");
            const years = this.container.querySelector("[data-macro-years]")!;
            years.replaceChildren();
            for (let year = Number(points[0].date.slice(0, 4)); year <= Number(points.at(-1)!.date.slice(0, 4)); year += 5) {
                const index = points.findIndex(point => point.date.startsWith(String(year)));
                if (index < 0) continue;
                const label = document.createElement("span");
                label.textContent = String(year);
                label.style.left = `${index / (points.length - 1) * 100}%`;
                years.append(label);
            }
            this.draw();
        } catch (error) {
            console.error("Macro regime:", error);
            this.container.querySelector("[data-macro-regime]")!.textContent = "Macro history unavailable";
        }
    }

    private draw() {
        const { x, y, width, height } = this.plot;
        const index = Math.floor(this.cursor);
        const point = this.points[index];
        const next = this.points[Math.min(index + 1, this.points.length - 1)];
        const fraction = this.cursor - index;
        const head = { x: point.x + (next.x - point.x) * fraction, y: point.y + (next.y - point.y) * fraction, regime: point.regime };
        const start = Math.max(0, index - TRAIL_MONTHS);
        const recent = this.points.slice(start, index + 1).concat({ ...point, ...head });
        this.container.querySelector("[data-macro-trail]")!.innerHTML = recent.slice(1).map((item, offset) => {
            const age = Math.max(0, this.cursor - (start + offset + 1));
            return `
            <line
                x1="${x + recent[offset].x * width}" y1="${y - recent[offset].y * height}"
                x2="${x + item.x * width}" y2="${y - item.y * height}"
                stroke="${regimes[item.regime]}" opacity="${.45 * Math.max(0, 1 - age / TRAIL_MONTHS) ** 4}"
            />`;
        }).join("");
        this.container.style.setProperty("--macro-color", regimes[point.regime]);
        for (const selector of ["[data-macro-head]", "[data-macro-halo]"]) {
            const circle = this.container.querySelector(selector)!;
            circle.setAttribute("cx", String(x + head.x * width));
            circle.setAttribute("cy", String(y - head.y * height));
        }
        const date = monthFormat.format(new Date(point.date));
        this.container.querySelector("[data-macro-date]")!.textContent = date;
        this.container.querySelector("[data-macro-regime]")!.textContent = point.regime;
        const info = this.container.querySelector<HTMLButtonElement>("[data-macro-info]")!;
        info.hidden = false;
        info.setAttribute("aria-label", `About ${point.regime}`);
        info.dataset.tooltip = explanations[point.regime];
        const reading = this.container.querySelector<HTMLElement>("[data-macro-date]")!;
        reading.dataset.tooltip = `US assessment as of ${point.date}. Growth ${point.growth.toFixed(2)}% vs potential ${point.growthBenchmark.toFixed(2)}%: ${sourceNames[point.growthSource]}, period ${point.growthDate}, release ${point.growthRelease}. Inflation ${point.inflation.toFixed(2)}% vs ${point.inflationBenchmark}%: ${sourceNames[point.inflationSource]}, period ${point.inflationDate}, release ${point.inflationRelease}. Annualised rates; above/below benchmarks, not acceleration.`;
        this.container.dataset.current = String(this.cursor >= this.points.length - 1);
        this.slider.value = String(index);
        this.slider.setAttribute("aria-valuetext", `${date}, ${point.regime}`);
    }

    private resize() {
        const chart = this.container.querySelector<SVGSVGElement>(".macro-chart")!;
        const width = chart.clientWidth;
        const height = chart.clientHeight;
        const left = 32;
        const right = width - 8;
        const top = 8;
        const bottom = height - 23;
        const x = (left + right) / 2;
        const y = (top + bottom) / 2;
        this.plot = { x, y, width: (right - left) / 2 - 3, height: (bottom - top) / 2 - 3 };
        chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
        chart.querySelectorAll(".macro-quadrant").forEach((rect, index) => {
            rect.setAttribute("x", String(index % 2 ? x : left));
            rect.setAttribute("y", String(index < 2 ? top : y));
            rect.setAttribute("width", String((right - left) / 2));
            rect.setAttribute("height", String((bottom - top) / 2));
        });
        chart.querySelectorAll(".macro-label").forEach((label, index) => {
            label.setAttribute("x", String(index % 2 ? right - 6 : left + 6));
            label.setAttribute("y", String(index < 2 ? top + 14 : bottom - 6));
        });
        const mask = chart.querySelector("[data-macro-mask-area]")!;
        mask.setAttribute("width", String(width));
        mask.setAttribute("height", String(height));
        chart.querySelector("[data-macro-label-gaps]")!.innerHTML = [...chart.querySelectorAll<SVGTextElement>(".macro-label")].map(label => {
            const box = label.getBBox();
            return `<rect x="${box.x - 4}" y="${box.y - 3}" width="${box.width + 8}" height="${box.height + 6}"/>`;
        }).join("");
        chart.querySelector(".macro-axes")!.setAttribute("d", `M${x} ${top}V${bottom}M${left} ${y}H${right}`);
        chart.querySelector(".macro-grid")!.setAttribute("d", `M${(left + x) / 2} ${top}V${bottom}M${(right + x) / 2} ${top}V${bottom}M${left} ${(top + y) / 2}H${right}M${left} ${(bottom + y) / 2}H${right}`);
        const labels = chart.querySelectorAll(".macro-axis-label");
        labels[0].setAttribute("x", String(x));
        labels[0].setAttribute("y", String(height - 8));
        labels[1].setAttribute("transform", `translate(12 ${y}) rotate(-90)`);
        if (this.points.length) this.draw();
    }

    private seek() {
        this.pause();
        this.cursor = Number(this.slider.value);
        this.draw();
    }

    private toggle() {
        if (this.frame) {
            this.pause();
            return;
        }
        if (this.cursor >= this.points.length - 1) this.cursor = 0;
        this.container.dataset.current = "false";
        this.started = undefined;
        this.play.setAttribute("aria-pressed", "true");
        this.play.setAttribute("aria-label", "Pause history");
        this.play.dataset.tooltip = "Pause history";
        this.frame = requestAnimationFrame(now => this.animate(now));
    }

    private animate(now: number) {
        this.started ??= now - this.cursor * 120;
        this.cursor = Math.min(this.points.length - 1, (now - this.started) / 120);
        this.draw();
        if (this.cursor < this.points.length - 1) this.frame = requestAnimationFrame(now => this.animate(now));
        else this.pause();
    }

    private pause() {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.play.setAttribute("aria-pressed", "false");
        this.play.setAttribute("aria-label", "Play history");
        this.play.dataset.tooltip = "Play history";
    }
}