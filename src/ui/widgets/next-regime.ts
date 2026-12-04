import { MacroRegime } from "../../types/macro-regime.js";

import type { Window } from "../../types/global.js";

const names = Object.values(MacroRegime);
const colors = names.map(name => `var(--outlook-${name.toLowerCase()})`);
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0 });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new NextRegimeWidget(container);
}

class NextRegimeWidget {
    private data?: Awaited<ReturnType<Window["metrics"]["nextRegime"]>>;
    private selected?: string;
    private lookAhead = 3;
    private model?: string;
    private request = 0;

    constructor(private readonly container: HTMLElement) {
        container.querySelector("[data-outlook-look-ahead]")!.addEventListener("input", event => {
            this.lookAhead = (event.target as HTMLInputElement).valueAsNumber;
            this.draw();
            const forecast = this.data?.forecasts.find(item => item.id === this.selected) ?? this.data?.forecasts.at(-1);
            if (forecast)
                window.dispatchEvent(new CustomEvent("macro-forecast-selected", { detail: { id: forecast.id, lookAhead: this.lookAhead, latest: !this.selected } }));
        });
        container.querySelector("[data-outlook-model]")!.addEventListener("change", event => {
            this.model = (event.target as HTMLSelectElement).value;
            this.selected = undefined;
            void this.load().then(() => window.dispatchEvent(new CustomEvent("forecast-model-selected", { detail: { model: this.model } })));
        });
        container.addEventListener("click", event => {
            const button = (event.target as Element).closest<HTMLElement>("[data-forecast], [data-outlook-latest]");
            if (!button || !this.data) return;
            if (button.dataset.forecast) this.selected = button.dataset.forecast;
            if (button.hasAttribute("data-outlook-latest")) this.selected = undefined;
            this.draw();
            const forecast = this.data.forecasts.find(item => item.id === this.selected) ?? this.data.forecasts.at(-1);
            if (forecast) window.dispatchEvent(new CustomEvent("macro-forecast-selected", { detail: { id: forecast.id, lookAhead: this.lookAhead, latest: !this.selected } }));
        });
        window.addEventListener("macro-forecast-selected", event => {
            const { id, lookAhead, latest } = (event as CustomEvent<{ id: string; lookAhead: number; latest?: boolean }>).detail;
            if (!this.data?.forecasts.some(forecast => forecast.id === id)) return;
            this.selected = latest ? undefined : id;
            this.lookAhead = lookAhead;
            this.draw();
        });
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
            const url = new URL("./api/metrics/next-regime", document.baseURI);
            url.searchParams.set("lookAhead", String(this.lookAhead));
            if (this.model) url.searchParams.set("model", this.model);
            const response = window.metrics ? await window.metrics.nextRegime(this.model, this.lookAhead)
                : await (await fetch(url)).json() as NonNullable<typeof this.data>;
            if (request !== this.request) return;
            this.data = response;
            this.container.querySelector<HTMLInputElement>("[data-outlook-look-ahead]")!.disabled = response.forecasts.length === 0;
            this.model = response.model;
            const selector = this.container.querySelector<HTMLSelectElement>("[data-outlook-model]")!;
            selector.innerHTML = `<button type="button"><selectedcontent></selectedcontent></button>`
                + response.models.map(model => `<option value="${model.id}">${model.name}</option>`).join("");
            const measurement = document.createElement("canvas").getContext("2d")!;
            measurement.font = getComputedStyle(selector).font;
            selector.style.width = `${Math.ceil(Math.max(...response.models.map(model => measurement.measureText(model.name).width))) + 22}px`;
            selector.value = this.model!;
            this.draw();
        } catch (error) {
            console.error("Next regime:", error);
            this.container.querySelector("[data-outlook-phase]")!.textContent = "Forecast unavailable";
        }
    }

    private draw() {
        const data = this.data!;
        const forecast = data.forecasts.find(item => item.id === this.selected) ?? data.forecasts.at(-1);
        if (!forecast) {
            this.container.querySelector("[data-outlook-phase]")!.textContent = "Waiting for ten years of macro history";
            return;
        }
        const point = forecast.points[this.lookAhead - 1];
        const phase = names.indexOf(point.regime);
        this.container.querySelector<HTMLElement>(".outlook-widget")!.style.setProperty("--outlook-color", colors[phase]);
        this.container.querySelector("[data-outlook-phase]")!.textContent = `${point.regime} · ${percent.format(point.probabilities[phase])}`;
        this.container.querySelector<HTMLElement>("[data-outlook-latest]")!.dataset.tooltip = data.models.find(model => model.id === forecast.model)!.description;
        this.container.querySelector<HTMLTemplateElement>("[data-tooltip-content]")!.innerHTML = this.explanation(forecast);
        const lookAhead = this.container.querySelector<HTMLInputElement>("[data-outlook-look-ahead]")!;
        lookAhead.value = String(this.lookAhead);
        lookAhead.setAttribute("aria-valuetext", `${this.lookAhead} month${this.lookAhead === 1 ? "" : "s"}`);
        this.container.querySelector("[data-outlook-look-ahead-label]")!.textContent = `${this.lookAhead}m`;
        this.container.querySelector("[data-outlook-probabilities]")!.innerHTML = names.map((name, index) => `
            <div class="outlook-probability">
                <span>${name}</span>
                <span class="outlook-probability-track" role="progressbar" aria-label="${name} probability"
                    aria-valuemin="0" aria-valuemax="100" aria-valuenow="${point.probabilities[index] * 100}">
                    <i style="width:${point.probabilities[index] * 100}%;background:${colors[index]}"></i>
                </span>
                <output>${percent.format(point.probabilities[index])}</output>
            </div>`).join("");
        const transition = this.container.querySelector<HTMLElement>("[data-outlook-transition]")!;
        transition.textContent = forecast.transition
            ? `Possible change: ${monthFormat.format(new Date(forecast.transition.from))}–${monthFormat.format(new Date(forecast.transition.to))} · ${percent.format(forecast.transition.probability)} within 6m`
            : "No phase changes in the simulated 6-month paths";
        this.drawHistory();
    }

    private drawHistory() {
        const monthly = new Map<string, NonNullable<typeof this.data>["forecasts"][number]>();
        const records = this.data!.forecasts.filter(forecast => forecast.backtest);
        for (const forecast of records) monthly.set(forecast.issued.slice(0, 7), forecast);
        const history = [...monthly.values()];
        const recent = history.slice(-12);
        this.container.querySelector("[data-outlook-history]")!.innerHTML = recent.length ? `
            <span></span><div class="outlook-ticks">${recent.map((forecast, index) => `<span>${index % 2 ? "" : monthFormat.format(new Date(forecast.points[this.lookAhead - 1].date)).slice(0, 3)}</span>`).join("")}</div>
            <span>Forecast</span><div class="outlook-track">${recent.map(forecast => this.cell(forecast, false)).join("")}</div>
            <span>Observed</span><div class="outlook-track">${recent.map(forecast => this.cell(forecast, true)).join("")}</div>`
            : "<span>No saved forecasts in this history yet</span>";
        const resolved = history.filter(forecast => forecast.observed.some(observed => observed.date === forecast.points[this.lookAhead - 1].date));
        let hits = 0;
        let baseline = 0;
        let brier = 0;
        for (const forecast of resolved) {
            const target = forecast.points[this.lookAhead - 1];
            const actual = forecast.observed.find(observed => observed.date === target.date)!;
            hits += Number(target.regime === actual.regime);
            baseline += Number(forecast.origin.regime === actual.regime);
            brier += target.probabilities.reduce((sum, probability, index) => sum + (probability - Number(names[index] === actual.regime)) ** 2, 0);
        }
        this.container.querySelector("[data-outlook-scores]")!.innerHTML = `
            <div>
                <span>Phase matched
                    <button type="button" aria-label="About phase matched" data-tooltip="The model correctly predicted the phase ${hits} times out of ${resolved.length} past forecasts.">
                        <svg viewBox="0 0 20 20" aria-hidden="true">
                            <circle cx="10" cy="10" r="7"/>
                            <path d="M10 10V14"/>
                            <circle cx="10" cy="6" r="1" fill="currentColor" stroke="none"/>
                        </svg>
                    </button>
                </span>
                <strong>${hits} / ${resolved.length}</strong>
            </div>
            <div>
                <span>Persistence
                    <button type="button" aria-label="About persistence" data-tooltip="Always predicting 'the phase stays the same' would get ${baseline} out of ${resolved.length} right. This is the baseline to beat.">
                        <svg viewBox="0 0 20 20" aria-hidden="true">
                            <circle cx="10" cy="10" r="7"/>
                            <path d="M10 10V14"/>
                            <circle cx="10" cy="6" r="1" fill="currentColor" stroke="none"/>
                        </svg>
                    </button>
                </span>
                <strong>${baseline} / ${resolved.length}</strong>
            </div>
            <div>
                <span>Probability error
                    <button type="button" aria-label="About probability error" data-tooltip="Brier score: lower is better, 0 is perfect.">
                        <svg viewBox="0 0 20 20" aria-hidden="true">
                            <circle cx="10" cy="10" r="7"/>
                            <path d="M10 10V14"/>
                            <circle cx="10" cy="6" r="1" fill="currentColor" stroke="none"/>
                        </svg>
                    </button>
                </span>
                <strong>${resolved.length ? (brier / resolved.length).toFixed(2) : "—"}</strong>
            </div>`;
    }

    private cell(forecast: NonNullable<typeof this.data>["forecasts"][number], observed: boolean) {
        const point = forecast.points[this.lookAhead - 1];
        const actual = forecast.observed.find(actual => actual.date === point.date);
        const phase = observed ? actual?.regime : point.regime;
        return `<button type="button" data-forecast="${forecast.id}" aria-pressed="${this.selected === forecast.id}"
            aria-label="${forecast.backtest ? "Backtest" : "Issued"} ${forecast.issued}, target ${point.date}: ${phase ?? "pending"}"
            data-tooltip="${forecast.issued} → ${point.date}: ${phase ?? "pending"}" data-pending="${!phase}"
            style="--cell-color:${phase ? colors[names.indexOf(phase)] : "transparent"}"></button>`;
    }

    private explanation(forecast: NonNullable<typeof this.data>["forecasts"][number]) {
        const point = forecast.points[this.lookAhead - 1];
        if (forecast.matrix) return `
            <div class="outlook-explanation">
                <table>
                    <thead><tr><th scope="col">From / to</th>${names.map(name => `<th scope="col">${name}</th>`).join("")}</tr></thead>
                    <tbody>${forecast.matrix.map((row, index) => `
                        <tr data-current="${names[index] === forecast.origin.regime}">
                            <th scope="row">${names[index]}</th>${row.map(value => `<td>${percent.format(value)}</td>`).join("")}
                        </tr>`).join("")}</tbody>
                </table>
            </div>`;
        const labels = ["Baseline", "Growth contribution", "Inflation contribution", "Central forecast"];
        const contributions = [...point.drivers, [point.growthGap, point.inflationGap]];
        const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
        return `
            <div class="outlook-explanation">
                <table>
                    <thead><tr><th scope="col">Contribution</th><th scope="col">Growth</th><th scope="col">Inflation</th></tr></thead>
                    <tbody>${contributions.map((row, index) => `
                        <tr><th scope="row">${labels[index]}</th>${row.map(value => `<td>${number.format(value)} pp</td>`).join("")}</tr>`).join("")}</tbody>
                </table>
            </div>`;
    }
}