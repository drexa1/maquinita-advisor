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
    private horizon = 3;
    private model?: string;
    private request = 0;
    private readonly source: HTMLSelectElement;

    constructor(private readonly container: HTMLElement) {
        this.source = container.querySelector("[data-outlook-source]")!;
        this.source.addEventListener("change", () => this.draw());
        container.querySelector("[data-outlook-model]")!.addEventListener("change", event => {
            this.model = (event.target as HTMLSelectElement).value;
            this.selected = undefined;
            void this.load().then(() => window.dispatchEvent(new CustomEvent("forecast-model-selected", { detail: { model: this.model } })));
        });
        container.addEventListener("click", event => {
            const button = (event.target as Element).closest<HTMLElement>("[data-forecast], [data-horizon], [data-outlook-latest]");
            if (!button || !this.data) return;
            if (button.dataset.forecast) this.selected = button.dataset.forecast;
            if (button.dataset.horizon) this.horizon = Number(button.dataset.horizon);
            if (button.hasAttribute("data-outlook-latest")) this.selected = undefined;
            this.draw();
            const forecast = this.data.forecasts.find(item => item.id === this.selected) ?? this.data.forecasts.at(-1);
            if (forecast) window.dispatchEvent(new CustomEvent("macro-forecast-selected", { detail: { id: forecast.id, horizon: this.horizon, latest: !this.selected } }));
        });
        window.addEventListener("macro-forecast-selected", event => {
            const { id, horizon, latest } = (event as CustomEvent<{ id: string; horizon: number; latest?: boolean }>).detail;
            if (!this.data?.forecasts.some(forecast => forecast.id === id)) return;
            this.selected = latest ? undefined : id;
            this.horizon = horizon;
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
            const first = !this.data;
            const url = new URL("./api/metrics/next-regime", document.baseURI);
            if (this.model) url.searchParams.set("model", this.model);
            const response = window.metrics ? await window.metrics.nextRegime(this.model)
                : await (await fetch(url)).json() as NonNullable<typeof this.data>;
            if (request !== this.request) return;
            this.data = response;
            this.model = response.model;
            const selector = this.container.querySelector<HTMLSelectElement>("[data-outlook-model]")!;
            selector.innerHTML = response.models.map((model, index) => `<option value="${model.id}">${index + 1}. ${model.name}</option>`).join("");
            selector.value = this.model!;
            const selectedModel = response.models.find(model => model.id === this.model)!;
            selector.dataset.tooltip = selectedModel.description;
            const score = this.container.querySelector<HTMLElement>("[data-outlook-model-score]")!;
            score.textContent = `3m Brier: validation ${selectedModel.validation.brier?.toFixed(2) ?? "—"} · held-out ${selectedModel.test.brier?.toFixed(2) ?? "—"}`;
            score.dataset.tooltip = `Models rank by earlier 70% of shared closed backtests; final 30% are held out from ranking. Validation n=${selectedModel.validation.n}, ${selectedModel.validation.from}–${selectedModel.validation.to}; test n=${selectedModel.test.n}, ${selectedModel.test.from}–${selectedModel.test.to}. Lower Brier is better. These are candidate rankings, not a guarantee of future performance.`;
            if (first) this.source.value = response.forecasts.some(forecast => !forecast.backtest && forecast.observed.length) ? "issued" : "backtest";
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
        const point = forecast.points[this.horizon - 1];
        const phase = names.indexOf(point.regime);
        this.container.querySelector<HTMLElement>(".outlook-widget")!.style.setProperty("--outlook-color", colors[phase]);
        this.container.querySelector("[data-outlook-phase]")!.textContent = `${point.regime} · ${percent.format(point.probabilities[phase])}`;
        this.container.querySelector("[data-outlook-target]")!.textContent = monthFormat.format(new Date(point.date));
        const issued = this.container.querySelector<HTMLElement>("[data-outlook-issued]")!;
        issued.textContent = `${forecast.backtest ? "Reconstructed backtest" : "Issued"} ${forecast.issued} · ${this.horizon} month-end${this.horizon === 1 ? "" : "s"} ahead`;
        issued.dataset.tooltip = `${forecast.model}; trained on ${forecast.training.observations} monthly pairs, ${forecast.training.from} to ${forecast.training.to}. Saved ${forecast.created}.`;
        this.container.querySelector("[data-outlook-future]")!.innerHTML = forecast.points.map((target, index) => {
            const segments = target.probabilities.map((probability, phase) => {
                const segment = document.createElement("i");
                segment.style.height = `${probability * 100}%`;
                segment.style.background = colors[phase];
                return segment.outerHTML;
            }).join("");
            return `
            <button type="button" class="outlook-month" data-horizon="${index + 1}" aria-pressed="${index === this.horizon - 1}"
                data-tooltip="${target.date}: ${target.regime}, ${percent.format(Math.max(...target.probabilities))}">
                <span class="outlook-stack">${segments}</span>
                <span>${monthFormat.format(new Date(target.date)).slice(0, 3)}</span>
            </button>`;
        }).join("");
        this.container.querySelector("[data-outlook-probabilities]")!.innerHTML = names.map((name, index) => `
            <span style="color:${colors[index]}">${name}<output>${percent.format(point.probabilities[index])}</output></span>`).join("");
        const transition = this.container.querySelector<HTMLElement>("[data-outlook-transition]")!;
        transition.textContent = forecast.transition
            ? `Possible change: ${monthFormat.format(new Date(forecast.transition.from))}–${monthFormat.format(new Date(forecast.transition.to))} · ${percent.format(forecast.transition.probability)} within 6m`
            : "No phase changes in the simulated 6-month paths";
        transition.dataset.tooltip = forecast.transition
            ? `Probability of leaving the issue-date phase at least once within six months, including paths that later return. Among paths that change, the displayed range contains the middle 80% of first exits.`
            : "This is a finite simulation estimate.";
        this.drawHistory();
        const actual = forecast.observed.find(observed => observed.date === point.date);
        const comparison = this.container.querySelector("[data-outlook-assessment]")!;
        comparison.innerHTML = actual
            ? `Forecast: <strong>${point.regime}</strong> · observed: <strong>${actual.regime}</strong><br>${point.regime === actual.regime ? "Phase matched" : "Phase missed"} · ${actual.inside ? "within" : "outside"} the 80% predicted region`
            : `${point.date > new Date().toISOString().slice(0, 10) ? "Pending: target month has not ended" : "Awaiting an archived observation for the target month"}`;
        this.container.querySelector("[data-outlook-drivers]")!.innerHTML = `
            <table>
                <thead><tr><th>Contribution (pp)</th><th>Growth</th><th>Inflation</th></tr></thead>
                <tbody>${["Baseline", "Growth history", "Inflation history"].map((name, index) => `<tr><td>${name}</td>${point.drivers[index].map(value => `<td>${value >= 0 ? "+" : ""}${value.toFixed(2)}</td>`).join("")}</tr>`).join("")}</tbody>
            </table>${forecast.matrix ? `<table><caption>One-month phase transitions</caption><thead><tr><th>From / to</th>${names.map(name => `<th>${name.slice(0, 3)}</th>`).join("")}</tr></thead><tbody>${forecast.matrix.map((row, index) => `<tr><td>${names[index]}</td>${row.map(value => `<td>${percent.format(value)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : ""}`;
    }

    private drawHistory() {
        const backtest = this.source.value === "backtest";
        const monthly = new Map<string, NonNullable<typeof this.data>["forecasts"][number]>();
        const records = this.data!.forecasts.filter(forecast => forecast.backtest === backtest);
        for (const forecast of records) monthly.set(forecast.issued.slice(0, 7), forecast);
        const history = [...monthly.values()];
        const recent = history.slice(-12);
        this.container.querySelector("[data-outlook-history-label]")!.textContent = `${this.horizon}m forecast / observed`;
        this.container.querySelector("[data-outlook-history]")!.innerHTML = recent.length ? `
            <span></span><div class="outlook-ticks">${recent.map((forecast, index) => `<span>${index % 2 ? "" : monthFormat.format(new Date(forecast.points[this.horizon - 1].date)).slice(0, 3)}</span>`).join("")}</div>
            <span>Forecast</span><div class="outlook-track">${recent.map(forecast => this.cell(forecast, false)).join("")}</div>
            <span>Observed</span><div class="outlook-track">${recent.map(forecast => this.cell(forecast, true)).join("")}</div>`
            : "<span>No saved forecasts in this history yet</span>";
        const resolved = history.filter(forecast => forecast.observed.some(observed => observed.date === forecast.points[this.horizon - 1].date));
        let hits = 0;
        let baseline = 0;
        let brier = 0;
        for (const forecast of resolved) {
            const target = forecast.points[this.horizon - 1];
            const actual = forecast.observed.find(observed => observed.date === target.date)!;
            hits += Number(target.regime === actual.regime);
            baseline += Number(forecast.origin.regime === actual.regime);
            brier += target.probabilities.reduce((sum, probability, index) => sum + (probability - Number(names[index] === actual.regime)) ** 2, 0);
        }
        this.container.querySelector("[data-outlook-scores]")!.innerHTML = `
            <div><span>Phase matched</span><strong>${hits} / ${resolved.length}</strong></div>
            <div data-tooltip="Predict that the issue-date phase persists"><span>Persistence</span><strong>${baseline} / ${resolved.length}</strong></div>
            <div data-tooltip="Multiclass Brier score: lower is better; range 0–2"><span>Probability error</span><strong>${resolved.length ? (brier / resolved.length).toFixed(2) : "—"}</strong></div>`;
        this.container.querySelector("[data-outlook-ledger]")!.innerHTML = `
            <table><thead><tr><th>Issued</th><th>Forecast</th><th>Observed</th></tr></thead>
                <tbody>${[...records].reverse().map(forecast => {
                    const target = forecast.points[this.horizon - 1];
                    const observed = forecast.observed.find(observed => observed.date === target.date);
                    return `<tr><td><button type="button" data-forecast="${forecast.id}" data-tooltip="Target ${target.date}">${forecast.issued}</button></td><td>${target.regime}</td><td>${observed?.regime ?? "Pending"}</td></tr>`;
                }).join("")}</tbody>
            </table>`;
    }

    private cell(forecast: NonNullable<typeof this.data>["forecasts"][number], observed: boolean) {
        const point = forecast.points[this.horizon - 1];
        const actual = forecast.observed.find(actual => actual.date === point.date);
        const phase = observed ? actual?.regime : point.regime;
        return `<button type="button" data-forecast="${forecast.id}" aria-pressed="${this.selected === forecast.id}"
            aria-label="${forecast.backtest ? "Backtest" : "Issued"} ${forecast.issued}, target ${point.date}: ${phase ?? "pending"}"
            data-tooltip="${forecast.issued} → ${point.date}: ${phase ?? "pending"}" data-pending="${!phase}"
            style="--cell-color:${phase ? colors[names.indexOf(phase)] : "transparent"}"></button>`;
    }
}