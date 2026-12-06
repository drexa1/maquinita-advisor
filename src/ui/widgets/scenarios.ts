import { parse } from "smol-toml";
import type { Asset, AssetsConfig } from "../../types/assets.js";
import type { ScenarioHypothesis } from "../../types/scenarios.js";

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
        container.addEventListener("click", this.step.bind(this));
        container.addEventListener("keydown", this.step.bind(this));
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
        const rows: HTMLElement[] = [];
        this.hypotheses.forEach((hypothesis, index) => {
            const asset = this.assets!.assets.find(asset => asset.id === hypothesis.asset);
            if (hypothesis.asset && !asset) return;
            rows.push(this.row(asset, index));
        });
        this.container.querySelector("[data-scenarios-list]")!.replaceChildren(...rows);
        this.publish();
    }

    private row(asset: Asset | undefined, index: number) {
        const hypothesis = this.hypotheses[index];
        const contribution = hypothesis.monthly_contribution ?? asset?.monthly_contribution ?? 0;
        const template = asset ? "[data-scenario-contribution]" : "[data-scenario-market]";
        const row = this.container.querySelector<HTMLTemplateElement>(template)!.content.firstElementChild!.cloneNode(true) as HTMLElement;
        row.dataset.scenario = String(index);
        if (hypothesis.id) row.dataset.scenarioId = hypothesis.id;
        const name = asset?.name ?? hypothesis.name!;
        row.querySelector("[data-scenario-name]")!.textContent = name;
        if (asset) {
            row.dataset.disabled = String(this.disabled.includes(asset.id));
            row.querySelector<HTMLElement>(".scenario-dot")!.dataset.type = asset.type;
            row.querySelector("[data-scenario-currency]")!.textContent = asset.currency;
            const input = row.querySelector<HTMLInputElement>("input")!;
            input.value = String(contribution);
            input.disabled = this.disabled.includes(asset.id);
            input.setAttribute("aria-label", `Monthly contribution for ${asset.name} in ${asset.currency}`);
            row.querySelectorAll<HTMLButtonElement>("button").forEach(button => button.disabled = input.disabled);
        } else {
            row.querySelector<HTMLElement>(".scenario-dot")!.style.color = hypothesis.color ?? "var(--muted)";
            const description = row.querySelector<HTMLElement>("[data-scenario-description]")!;
            description.textContent = hypothesis.description ?? hypothesis.name!;
            description.hidden = !hypothesis.description;
        }
        const toggle = row.querySelector<HTMLButtonElement>(".scenario-toggle")!;
        toggle.setAttribute("aria-checked", String(hypothesis.enabled ?? contribution > 0));
        toggle.setAttribute("aria-label", `Apply ${name} scenario`);
        return row;
    }

    private input(event: Event) {
        const input = event.target as HTMLInputElement;
        if (!input.matches("[data-monthly-contribution]") || !input.validity.valid || Number.isNaN(input.valueAsNumber)) return;
        const row = input.closest<HTMLElement>("[data-scenario]")!;
        const hypothesis = this.hypotheses[Number(row.dataset.scenario)];
        hypothesis.monthly_contribution = input.valueAsNumber;
        hypothesis.enabled = true;
        row.querySelector(".scenario-toggle")!.setAttribute("aria-checked", "true");
        this.publish();
    }

    private step(event: Event) {
        let input: HTMLInputElement;
        let amount: number;
        if (event instanceof KeyboardEvent) {
            input = event.target as HTMLInputElement;
            if (!input.matches("[data-monthly-contribution]") || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault();
            amount = event.key === "ArrowUp" ? 50 : -50;
        } else {
            const button = (event.target as Element).closest<HTMLButtonElement>("[data-step]");
            if (!button) return;
            input = button.closest(".scenario-contribution")!.querySelector("input")!;
            amount = Number(button.dataset.step);
        }
        input.value = String(Math.max(0, (input.valueAsNumber || 0) + amount));
        input.dispatchEvent(new Event("input", { bubbles: true }));
    }

    private toggle(event: Event) {
        const toggle = (event.target as Element).closest<HTMLButtonElement>(".scenario-toggle");
        if (!toggle) return;
        const hypothesis = this.hypotheses[Number(toggle.closest<HTMLElement>("[data-scenario]")!.dataset.scenario)];
        hypothesis.enabled = toggle.getAttribute("aria-checked") !== "true";
        toggle.setAttribute("aria-checked", String(hypothesis.enabled));
        if (hypothesis.enabled && hypothesis.group) {
            for (const other of this.hypotheses)
                if (other !== hypothesis && other.group === hypothesis.group) other.enabled = false;
            this.paint();
            return;
        }
        this.publish();
    }

    private publish() {
        if (!this.assets) return;
        const contributions: Record<string, number> = {};
        for (const hypothesis of this.hypotheses) {
            const asset = this.assets.assets.find(asset => asset.id === hypothesis.asset);
            if (!asset) continue;
            const contribution = hypothesis.monthly_contribution ?? asset.monthly_contribution ?? 0;
            contributions[asset.id] = (hypothesis.enabled ?? contribution > 0) ? contribution : 0;
        }
        const hypotheses = this.hypotheses.filter(hypothesis => !hypothesis.asset && hypothesis.enabled);
        window.dispatchEvent(new CustomEvent("scenarios-updated", { detail: { contributions, hypotheses } }));
    }
}