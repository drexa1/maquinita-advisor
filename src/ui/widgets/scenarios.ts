import { parse } from "smol-toml";
import type { Asset, AssetsConfig } from "../../types/assets.js";
import type { ScenarioHypothesis } from "../../types/scenarios.js";

const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new ScenariosWidget(container);
}

class ScenariosWidget {
    assets?: AssetsConfig;
    disabled: string[] = [];
    hypotheses: ScenarioHypothesis[] = [];

    constructor(private readonly container: HTMLElement) {
        window.addEventListener("assets-updated", event => {
            const { config, disabled } = (event as CustomEvent<{ config: AssetsConfig; disabled: string[] }>).detail;
            this.assets = config;
            this.disabled = disabled;
            this.paint();
        });
        window.addEventListener("scenarios-requested", this.publish.bind(this));
        container.addEventListener("input", this.input.bind(this));
        container.addEventListener("click", this.toggle.bind(this));
        if (window.widget)
            window.widget.onScenariosChange(this.load.bind(this));
        else {
            const events = new EventSource(new URL("./api/scenarios/events", document.baseURI));
            events.onmessage = this.load.bind(this);
        }
        window.dispatchEvent(new Event("assets-requested"));
        void this.load();
    }

    private async load() {
        try {
            const text = window.widget ? await window.widget.scenarios()
                : await (await fetch(new URL("./api/scenarios/", document.baseURI))).text();
            const { scenario = [] } = parse(text) as { scenario?: ScenarioHypothesis[] };
            this.hypotheses = scenario;
            this.paint();
        } catch (error) {
            console.error("Scenarios:", error);
        }
    }

    private paint() {
        if (!this.assets) return;
        this.container.querySelector("[data-scenarios-list]")!.replaceChildren(...this.hypotheses.flatMap((hypothesis, index) => {
            const asset = this.assets!.assets.find(asset => asset.id === hypothesis.asset);
            return asset ? [this.row(asset, index)] : [];
        }));
        this.publish();
    }

    private row(asset: Asset, index: number) {
        const hypothesis = this.hypotheses[index];
        const currency = hypothesis.currency ?? asset.currency;
        const rates = this.assets!.exchangeRate.rates;
        const current = (asset.monthly_contribution ?? 0) * rates[asset.currency] / rates[currency];
        const row = (this.container.querySelector("template")! as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLElement;
        row.dataset.scenario = String(index);
        row.dataset.disabled = String(this.disabled.includes(asset.id));
        row.querySelector<HTMLElement>(".scenario-dot")!.dataset.type = asset.type;
        row.querySelector("[data-scenario-name]")!.textContent = asset.name;
        row.querySelector("[data-scenario-current]")!.textContent = `${number.format(current)} →`;
        row.querySelector("[data-scenario-currency]")!.textContent = `${currency} / month`;
        const input = row.querySelector<HTMLInputElement>("input")!;
        input.value = String(hypothesis.monthly_contribution);
        input.disabled = this.disabled.includes(asset.id);
        input.setAttribute("aria-label", `Monthly contribution for ${asset.name} in ${currency}`);
        const toggle = row.querySelector<HTMLButtonElement>("button")!;
        toggle.disabled = input.disabled;
        toggle.setAttribute("aria-checked", String(hypothesis.enabled ?? false));
        toggle.setAttribute("aria-label", `Apply contribution scenario for ${asset.name}`);
        return row;
    }

    private input(event: Event) {
        const input = event.target as HTMLInputElement;
        if (!input.matches("[data-monthly-contribution]") || !input.validity.valid || Number.isNaN(input.valueAsNumber)) return;
        const row = input.closest<HTMLElement>("[data-scenario]")!;
        const hypothesis = this.hypotheses[Number(row.dataset.scenario)];
        hypothesis.monthly_contribution = input.valueAsNumber;
        hypothesis.enabled = true;
        row.querySelector("button")!.setAttribute("aria-checked", "true");
        this.publish();
    }

    private toggle(event: Event) {
        const toggle = (event.target as Element).closest<HTMLButtonElement>(".scenario-toggle");
        if (!toggle) return;
        const hypothesis = this.hypotheses[Number(toggle.closest<HTMLElement>("[data-scenario]")!.dataset.scenario)];
        hypothesis.enabled = !hypothesis.enabled;
        toggle.setAttribute("aria-checked", String(hypothesis.enabled));
        this.publish();
    }

    private publish() {
        if (!this.assets) return;
        const contributions: Record<string, number> = {};
        for (const hypothesis of this.hypotheses) {
            if (!hypothesis.enabled) continue;
            const asset = this.assets.assets.find(asset => asset.id === hypothesis.asset);
            if (!asset) continue;
            const rates = this.assets.exchangeRate.rates;
            contributions[asset.id] = hypothesis.monthly_contribution * rates[hypothesis.currency ?? asset.currency] / rates[asset.currency];
        }
        window.dispatchEvent(new CustomEvent("scenarios-updated", { detail: contributions }));
    }
}