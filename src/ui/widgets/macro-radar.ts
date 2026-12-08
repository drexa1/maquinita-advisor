import type { Window } from "../../types/global.js";
import type { Region } from "../../types/macro-regime.js";

const regimes: Record<string, string> = {
    Goldilocks: "var(--macro-goldilocks)",
    Reflation: "var(--macro-reflation)",
    Stagflation: "var(--macro-stagflation)",
    Slowdown: "var(--macro-slowdown)"
};
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const TRAIL_MONTHS = 36;
const REVEAL_MS = 2200;
const explanations: Record<string, string> = {
    Goldilocks: [
        "Goldilocks (Rising Growth, Falling Inflation)\nExpansion paired with cooling prices.",
        "Traditionally works: stocks, especially growth, tech and consumer discretionary, benefit from stronger earnings and easing rate pressure.",
        "Traditionally struggles: commodities can lag as inflation cools; cash may trail equities when interest rates fall."
    ].join("\n\n"),
    Reflation: [
        "Reflation (Rising Growth, Rising Inflation)\nStrong activity paired with picking-up inflation.",
        "Traditionally works: commodities, cyclicals and real assets gain from demand and pricing; financials can benefit from wider lending margins.",
        "Traditionally struggles: fixed income, especially long-duration bonds, loses value when inflation drives interest rates higher."
    ].join("\n\n"),
    Stagflation: [
        "Stagflation (Falling Growth, Rising Inflation)\nSlowing activity alongside sticky or rising prices.",
        "Traditionally works: cash limits price swings; defensives offer steadier earnings; commodities and precious metals can benefit from inflation shocks.",
        "Traditionally struggles: stocks face weaker earnings and higher costs; nominal bonds lose purchasing power and can fall if rates rise."
    ].join("\n\n"),
    Slowdown: [
        "Slowdown (Falling Growth, Falling Inflation)\nActivity weakens while price pressures ease.",
        "Traditionally works: high-quality government bonds, especially longer-duration ones, gain value when interest rates fall.",
        "Traditionally struggles: cyclicals and commodities face weaker demand; riskier credit suffers when defaults rise."
    ].join("\n\n")
};
const sourceNames: Record<string, string> = {
    "us.gdp_nowcast": "Atlanta Fed GDPNow estimate",
    "us.gdp_growth_monthly": "BBK monthly GDP estimate",
    "us.gdp_level": "BEA released GDP",
    "us.pce_nowcast": "Cleveland Fed PCE estimate",
    "us.pce_index": "BEA released PCE, 3-month annualised",
    "eu.gdp_growth_monthly": "Eurocoin underlying quarterly GDP estimate, annualised",
    "eu.gdp_growth": "Eurostat released GDP, annualised",
    "eu.headline_cpi": "Euro-area headline HICP, year on year"
};

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new MacroRadarWidget(container);
}

class MacroRadarWidget {
    points: Awaited<ReturnType<Window["metrics"]["macroRadar"]>> = [];
    forecasts: Awaited<ReturnType<Window["metrics"]["macroOutlook"]>>["forecasts"] = [];
    forecastId?: string;
    region: Region = (window.localStorage.getItem("macro.region")?.toLowerCase() as Region | null) ?? "us";
    lookAhead = 3;
    model?: string;
    request = 0;
    cursor = 0;
    frame = 0;
    started: number | undefined;
    revealStart?: number;
    plot = { x: 315, y: 139, width: 264, height: 118 };
    readonly slider: HTMLInputElement;
    readonly play: HTMLButtonElement;

    constructor(private readonly container: HTMLElement) {
        window.addEventListener("macro-region-selected", event => {
            this.region = (event as CustomEvent<Region>).detail;
            this.forecastId = this.model = undefined;
            this.cursor = this.points.length - 1;
            this.pause();
            this.play.disabled = this.slider.disabled = true;
            this.container.querySelector("[data-macro-regime]")!.textContent = "Loading history";
            this.container.querySelector("[data-macro-drawing]")!.setAttribute("visibility", "hidden");
            this.revealStart = undefined;
            void this.load();
        });
        this.slider = container.querySelector("[data-macro-time]")!;
        this.play = container.querySelector("[data-macro-play]")!;
        this.slider.addEventListener("input", () => this.seek());
        this.play.addEventListener("click", () => this.toggle());
        window.addEventListener("forecast-model-selected", event => {
            const { model, lookAhead } = (event as CustomEvent<{ model: string; lookAhead: number }>).detail;
            this.model = model;
            this.lookAhead = lookAhead;
            this.forecastId = undefined;
            this.cursor = this.points.length - 1;
            void this.load();
        });
        window.addEventListener("macro-forecast-selected", event => {
            const { id, lookAhead, latest } = (event as CustomEvent<{ id: string; lookAhead: number; latest?: boolean }>).detail;
            const forecast = this.forecasts.find(forecast => forecast.id === id);
            if (!forecast) return;
            this.forecastId = latest ? undefined : id;
            this.lookAhead = lookAhead;
            const target = forecast.points[lookAhead - 1];
            const date = target.date < this.points.at(-1)!.date ? target.date : this.points.at(-1)!.date;
            this.cursor = Math.max(0, this.points.findIndex(point => point.date.slice(0, 7) === date.slice(0, 7)));
            this.pause();
            this.resize();
        });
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
            const request = ++this.request;
            const following = !this.points.length || this.cursor >= this.points.length - 1;
            const selected = this.points[Math.floor(this.cursor)]?.date;
            const url = new URL("./api/metrics/macro-outlook", document.baseURI);
            url.searchParams.set("lookAhead", String(this.lookAhead));
            url.searchParams.set("region", this.region);
            if (this.model) url.searchParams.set("model", this.model);
            const response = window.metrics ? await window.metrics.macroOutlook(this.model, this.lookAhead, this.region)
                : await (await fetch(url)).json() as Awaited<ReturnType<Window["metrics"]["macroOutlook"]>>;
            if (request !== this.request) return;
            this.model = response.model;
            this.container.querySelector(".macro-chart")!.setAttribute("aria-label", `${this.region === "eu" ? "Euro-area" : "US"} growth relative to potential and inflation relative to 2% through time`);
            const points = response.history;
            this.forecasts = response.forecasts;
            this.pause();
            this.points = points;
            this.play.disabled = this.slider.disabled = points.length === 0;
            if (!points.length) {
                this.container.querySelector("[data-macro-regime]")!.textContent = "Waiting for macro data";
                this.container.querySelector<HTMLElement>("[data-macro-info]")!.hidden = true;
                this.container.dataset.current = "false";
                return;
            }
            this.container.querySelector("[data-macro-drawing]")!.removeAttribute("visibility");
            this.revealStart ??= performance.now();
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
            this.resize();
        } catch (error) {
            console.error("Macro regime:", error);
            this.container.querySelector("[data-macro-regime]")!.textContent = "Macro history unavailable";
        }
    }

    private draw() {
        const chart = this.container.querySelector<SVGSVGElement>(".macro-chart")!;
        const elapsed = performance.now() - (this.revealStart ?? 0);
        if (this.revealStart !== undefined && elapsed < REVEAL_MS) {
            chart.dataset.reveal = "true";
            chart.style.setProperty("--reveal-elapsed", `${-elapsed}ms`);
        } else {
            delete chart.dataset.reveal;
        }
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
                pathLength="1" style="--reveal-delay: ${offset * 18}ms"
            />`;
        }).join("");
        this.container.querySelector<HTMLElement>(".macro-widget")!.style.setProperty("--macro-color", regimes[point.regime]);
        for (const selector of ["[data-macro-head]", "[data-macro-halo]"]) {
            const circle = this.container.querySelector(selector)!;
            circle.setAttribute("cx", String(x + head.x * width));
            circle.setAttribute("cy", String(y - head.y * height));
        }
        const date = monthFormat.format(new Date(point.date));
        this.container.querySelector("[data-macro-date]")!.textContent = date;
        this.container.querySelector("[data-macro-regime]")!.textContent = point.regime;
        this.container.querySelector("[data-macro-growth]")!.textContent = `${point.growth.toFixed(2)}%`;
        this.container.querySelector("[data-macro-inflation]")!.textContent = `${point.inflation.toFixed(2)}%`;
        const info = this.container.querySelector<HTMLButtonElement>("[data-macro-info]")!;
        info.hidden = false;
        info.setAttribute("aria-label", `About ${point.regime}`);
        info.dataset.tooltip = explanations[point.regime];
        const reading = this.container.querySelector<HTMLElement>("[data-macro-date]")!;
        reading.dataset.tooltip = `${this.region === "eu" ? "Euro-area" : "US"} assessment as of ${point.date}. Growth ${point.growth.toFixed(2)}% vs potential ${point.growthBenchmark.toFixed(2)}%: ${sourceNames[point.growthSource]}, period ${point.growthDate}, release ${point.growthRelease}. Inflation ${point.inflation.toFixed(2)}% vs ${point.inflationBenchmark}%: ${sourceNames[point.inflationSource]}, period ${point.inflationDate}, release ${point.inflationRelease}. Growth annualised; ${this.region === "eu" ? "HICP year on year" : "PCE annualised"}. Above/below benchmarks, not acceleration.`;
        this.container.dataset.current = String(this.cursor >= this.points.length - 1);
        this.slider.value = String(index);
        this.slider.setAttribute("aria-valuetext", `${date}, ${point.regime}`);
        this.drawForecast(point);
    }

    private drawForecast(point: typeof this.points[number]) {
        const forecast = this.forecasts.find(forecast => forecast.id === this.forecastId)
            ?? (this.cursor >= this.points.length - 1 ? this.forecasts.at(-1)
                : [...this.forecasts].reverse().find(forecast => forecast.issued.slice(0, 7) === point.date.slice(0, 7)));
        const drawing = this.container.querySelector("[data-macro-forecast]")!;
        if (!forecast) {
            drawing.replaceChildren();
            return;
        }
        const { x, y, width, height } = this.plot;
        const future = forecast.points.slice(0, this.lookAhead);
        const positions = [forecast.origin, ...future].map(point => [x + point.x * width, y - point.y * height]);
        const path = positions.slice(1).map((position, index) => {
            const start = positions[index];
            const previous = positions[Math.max(0, index - 1)];
            const next = positions[Math.min(positions.length - 1, index + 2)];
            const first = start.map((value, axis) => value + (position[axis] - previous[axis]) / 6);
            const second = position.map((value, axis) => value - (next[axis] - start[axis]) / 6);
            return `C${first.join(" ")} ${second.join(" ")} ${position.join(" ")}`;
        }).join(" ");
        const end = future.at(-1)!;
        const [endX, endY] = positions.at(-1)!;
        drawing.innerHTML = `
            <path class="macro-projection macro-reveal-fade" d="M${positions[0].join(" ")} ${path}" style="--reveal-delay: 400ms"/>
            <circle class="macro-forecast-dot macro-reveal-fade" cx="${positions[0][0]}" cy="${positions[0][1]}" r="2" style="--reveal-delay: 650ms"/>
            <circle class="macro-forecast-dot macro-reveal-fade" cx="${endX}" cy="${endY}" r="2" style="--reveal-delay: 700ms"
                data-tooltip="${end.date}: ${end.regime}, ${Math.round(Math.max(...end.probabilities) * 100)}%"/>
            <text class="macro-forecast-marker macro-reveal-fade" x="${endX + 5}" y="${endY + 10}" style="--reveal-delay: 750ms">+${this.lookAhead}m</text>`;
        const target = future.find(target => target.date.slice(0, 7) === point.date.slice(0, 7));
        const actual = target && forecast.observed.find(observed => observed.date === target.date);
        if (target) {
            const growth = actual?.growthGap ?? point.growth - point.growthBenchmark;
            const inflation = actual?.inflationGap ?? point.inflation - point.inflationBenchmark;
            const a = target.covariance[0][0];
            const b = target.covariance[0][1];
            const c = target.covariance[1][1];
            const dx = growth - target.growthGap;
            const dy = inflation - target.inflationGap;
            const inside = actual?.inside ?? (c * dx * dx - 2 * b * dx * dy + a * dy * dy) / (a * c - b * b) <= target.radius ** 2;
            this.container.querySelector<HTMLElement>(".macro-widget")!.style.setProperty("--macro-drift-color", inside ? "var(--macro-goldilocks)" : "var(--macro-stagflation)");
            drawing.insertAdjacentHTML("beforeend", `<line class="macro-drift macro-reveal-fade" style="--reveal-delay: 850ms" x1="${x + target.x * width}" y1="${y - target.y * height}" x2="${x + (actual?.x ?? point.x) * width}" y2="${y - (actual?.y ?? point.y) * height}"/>`);
        }
    }

    private resize() {
        const chart = this.container.querySelector<SVGSVGElement>(".macro-chart")!;
        const width = chart.clientWidth;
        const height = chart.clientHeight;
        const left = 32;
        const right = width - 8;
        const outlook = this.container.parentElement?.querySelector(".outlook-probabilities");
        const top = outlook ? Math.max(8, outlook.getBoundingClientRect().top - chart.getBoundingClientRect().top) : 8;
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
        chart.querySelector("[data-macro-growth]")!.setAttribute("x", String(left));
        chart.querySelector("[data-macro-growth]")!.setAttribute("y", String(height - 8));
        chart.querySelector("[data-macro-inflation]")!.setAttribute("y", String(bottom - 8));
        if (this.points.length) this.draw();
    }

    private seek() {
        this.pause();
        this.forecastId = undefined;
        this.cursor = Number(this.slider.value);
        this.draw();
    }

    private toggle() {
        if (this.frame) {
            this.pause();
            return;
        }
        if (this.cursor >= this.points.length - 1) this.cursor = 0;
        this.forecastId = undefined;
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