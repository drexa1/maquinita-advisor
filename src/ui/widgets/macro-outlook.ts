import { MacroRegime } from "../../types/macro-regime.js";

import type { Window } from "../../types/global.js";
import type { Region } from "../../types/macro-regime.js";

const names = Object.values(MacroRegime);
const colors = names.map(name => `var(--outlook-${name.toLowerCase()})`);
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0 });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new MacroOutlookWidget(container);
}

class MacroOutlookWidget {
    data?: Awaited<ReturnType<Window["metrics"]["macroOutlook"]>>;
    selected?: string;
    region: Region = (window.localStorage.getItem("macro.region")?.toLowerCase() as Region | null) ?? "us";
    lookAhead = 3;
    model?: string;
    automatic = true;
    request = 0;

    constructor(private readonly container: HTMLElement) {
        for (const track of container.querySelectorAll(".outlook-track"))
            track.innerHTML = '<button type="button" disabled></button>'.repeat(12);
        container.querySelector("[data-outlook-look-ahead]")!.addEventListener("input", event => {
            this.lookAhead = (event.target as HTMLInputElement).valueAsNumber;
            this.draw();
            const forecast = this.data?.forecasts.find(item => item.id === this.selected) ?? this.data?.forecasts.at(-1);
            if (forecast)
                window.dispatchEvent(new CustomEvent("macro-forecast-selected", { detail: { id: forecast.id, lookAhead: this.lookAhead, latest: !this.selected } }));
            if (this.automatic) {
                this.selected = undefined;
                void this.load(true);
            }
        });
        container.querySelector("[data-outlook-model]")!.addEventListener("change", event => {
            this.automatic = false;
            this.model = (event.target as HTMLSelectElement).value;
            this.selected = undefined;
            void this.load(true);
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
        window.addEventListener("macro-region-selected", event => {
            this.region = (event as CustomEvent<Region>).detail;
            this.selected = this.model = undefined;
            this.automatic = true;
            this.container.querySelector("[data-outlook-phase]")!.textContent = "Loading forecast";
            this.container.querySelector(".outlook-widget")!.setAttribute("aria-busy", "true");
            void this.load(true);
        });
        window.addEventListener("macro-outlook-requested", () => {
            if (this.data) this.draw();
        });
        if (window.metrics) window.metrics.onChange(() => { void this.load(); });
        else {
            const events = new EventSource(new URL("./api/metrics/events", document.baseURI));
            events.onmessage = () => { void this.load(); };
        }
        void this.load();
    }

    private async load(chooseModel = false) {
        try {
            const request = ++this.request;
            const url = new URL("./api/metrics/macro-outlook", document.baseURI);
            url.searchParams.set("lookAhead", String(this.lookAhead));
            url.searchParams.set("region", this.region);
            if (!this.automatic && this.model) url.searchParams.set("model", this.model);
            const model = this.automatic ? undefined : this.model;
            const response = window.metrics ? await window.metrics.macroOutlook(model, this.lookAhead, this.region)
                : await (await fetch(url)).json() as NonNullable<typeof this.data>;
            if (request !== this.request) return;
            const previousModel = this.data?.model;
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
            selector.disabled = response.forecasts.length === 0;
            this.container.querySelector<HTMLButtonElement>("[data-outlook-latest]")!.disabled = response.forecasts.length === 0;
            this.draw();
            this.container.querySelector(".outlook-widget")!.setAttribute("aria-busy", "false");
            if (chooseModel || previousModel !== this.model)
                window.dispatchEvent(new CustomEvent("forecast-model-selected", { detail: { model: this.model, lookAhead: this.lookAhead } }));
        } catch (error) {
            console.error("Macro outlook:", error);
            this.container.querySelector(".outlook-widget")!.setAttribute("aria-busy", "false");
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
        const latest = data.forecasts.at(-1)!;
        window.dispatchEvent(new CustomEvent("macro-inflation-updated", { detail:
            latest.points.map(point => (latest.origin.inflationBenchmark + point.inflationGap) / 100)
        }));
        const point = forecast.points[this.lookAhead - 1];
        const phase = names.indexOf(point.regime);
        this.container.querySelector<HTMLElement>(".outlook-widget")!.style.setProperty("--outlook-color", colors[phase]);
        this.container.querySelector("[data-outlook-phase]")!.textContent = `${point.regime} Â· ${percent.format(point.probabilities[phase])}`;
        this.container.querySelector<HTMLElement>("[data-outlook-latest]")!.dataset.tooltip = data.models.find(model => model.id === forecast.model)!.description;
        this.container.querySelector<HTMLTemplateElement>("[data-tooltip-content]")!.innerHTML = this.explanation(forecast);
        const lookAhead = this.container.querySelector<HTMLInputElement>("[data-outlook-look-ahead]")!;
        lookAhead.value = String(this.lookAhead);
        lookAhead.setAttribute("aria-valuetext", `${this.lookAhead} month${this.lookAhead === 1 ? "" : "s"}`);
        this.container.querySelector("[data-outlook-look-ahead-label]")!.textContent = `${this.lookAhead}m`;
        this.container.querySelectorAll<HTMLElement>(".outlook-probability").forEach((row, index) => {
            row.querySelector("[role='progressbar']")!.setAttribute("aria-valuenow", String(point.probabilities[index] * 100));
            const bar = row.querySelector("i")!;
            bar.style.width = `${point.probabilities[index] * 100}%`;
            bar.style.background = colors[index];
            row.querySelector("output")!.textContent = percent.format(point.probabilities[index]);
        });
        const transition = this.container.querySelector<HTMLElement>("[data-outlook-transition]")!;
        transition.textContent = forecast.transition
            ? `Possible change: ${monthFormat.format(new Date(forecast.transition.from))}â€“${monthFormat.format(new Date(forecast.transition.to))} Â· ${percent.format(forecast.transition.probability)} within 6m`
            : "No phase changes in the simulated 6-month paths";
        this.drawHistory();
    }

    private drawHistory() {
        const monthly = new Map<string, NonNullable<typeof this.data>["forecasts"][number]>();
        const records = this.data!.forecasts.filter(forecast => forecast.backtest);
        for (const forecast of records) monthly.set(forecast.issued.slice(0, 7), forecast);
        const history = [...monthly.values()];
        const recent = history.slice(-12);
        this.container.querySelector(".outlook-ticks")!.innerHTML = recent.map((forecast, index) =>
            `<span>${index % 2 ? "" : monthFormat.format(new Date(forecast.points[this.lookAhead - 1].date)).slice(0, 3)}</span>`).join("");
        this.container.querySelectorAll<HTMLElement>(".outlook-track").forEach((track, observed) => {
            if (track.children.length !== recent.length)
                track.innerHTML = '<button type="button" disabled></button>'.repeat(recent.length);
            recent.forEach((forecast, index) => {
                const point = forecast.points[this.lookAhead - 1];
                const actual = forecast.observed.find(actual => actual.date === point.date);
                const phase = observed ? actual?.regime : point.regime;
                const button = track.children[index] as HTMLButtonElement;
                button.disabled = false;
                button.dataset.forecast = forecast.id;
                button.dataset.pending = String(!phase);
                button.setAttribute("aria-pressed", String(this.selected === forecast.id));
                button.setAttribute("aria-label", `${forecast.backtest ? "Backtest" : "Issued"} ${forecast.issued}, target ${point.date}: ${phase ?? "pending"}`);
                button.dataset.tooltip = `${forecast.issued} \u2192 ${point.date}: ${phase ?? "pending"}`;
                button.style.setProperty("--cell-color", phase ? colors[names.indexOf(phase)] : "transparent");
                button.style.setProperty("--reveal-delay", `${index * 45}ms`);
            });
        });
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
        this.container.querySelector("[data-outlook-hits]")!.textContent = `${hits} / ${resolved.length}`;
        this.container.querySelector("[data-outlook-baseline]")!.textContent = `${baseline} / ${resolved.length}`;
        this.container.querySelector("[data-outlook-error]")!.textContent = resolved.length ? (brier / resolved.length).toFixed(2) : "\u2014";
        this.container.querySelector<HTMLElement>("[aria-label='About phase matched']")!.dataset.tooltip =
            `The model correctly predicted the phase ${hits} times out of ${resolved.length} past forecasts.`;
        this.container.querySelector<HTMLElement>("[aria-label='About persistence']")!.dataset.tooltip =
            `Always predicting 'the phase stays the same' would get ${baseline} out of ${resolved.length} right. This is the baseline to beat.`;
    }

    private explanation(forecast: NonNullable<typeof this.data>["forecasts"][number]) {
        const point = forecast.points[this.lookAhead - 1];
        if (forecast.matrix) return `
            <div class="outlook-explanation">
                <table>
                    <thead><tr><th scope="col">From/To</th>${names.map(name => `<th scope="col">${name}</th>`).join("")}</tr></thead>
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