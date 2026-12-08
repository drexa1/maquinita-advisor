import { parse } from "smol-toml";
import type { WidgetAPI } from "../../types/global.js";
import type { Asset, AssetsConfig, AssetsList } from "../../types/assets.js";
import type { ScenarioHypothesis } from "../../types/scenarios.js";
import { renderIcons } from "../layout.js";

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new ScenariosWidget(container);
}

class ScenariosWidget {
    assets?: AssetsList;
    disabled: string[] = JSON.parse(window.localStorage.getItem("assets.disabled") ?? "[]");
    hypotheses: ScenarioHypothesis[] = [];
    loaded = false;
    revealStart?: number;
    widget: WidgetAPI | undefined = window.widget;

    constructor(private readonly container: HTMLElement) {
        window.addEventListener("assets-updated", event => {
            const { config, disabled } = (event as CustomEvent<{ config: AssetsConfig; disabled: string[] }>).detail;
            if (this.assets && JSON.stringify([this.assets.assets, this.disabled]) === JSON.stringify([config.assets, disabled])) return;
            this.assets = config;
            this.disabled = disabled;
            this.paint();
        });
        window.addEventListener("scenarios-requested", this.publish.bind(this));
        let scrollTimer: ReturnType<typeof setTimeout> | undefined;
        const showScrollbar = (event: Event) => {
            const list = (event.target as Element).closest<HTMLElement>("[data-scenarios-list]");
            if (!list) return;
            list.setAttribute("data-scrolling", "true");
            clearTimeout(scrollTimer);
            scrollTimer = setTimeout(() => list.removeAttribute("data-scrolling"), 800);
        };
        container.addEventListener("scroll", showScrollbar, true);
        container.addEventListener("wheel", showScrollbar, { passive: true });
        container.addEventListener("input", this.input.bind(this));
        container.addEventListener("click", this.step.bind(this));
        container.addEventListener("keydown", this.step.bind(this));
        container.addEventListener("click", this.toggle.bind(this));
        if (this.widget)
            this.widget.onScenariosChange(this.load.bind(this));
        else {
            const events = new EventSource(new URL("./api/scenarios/events", document.baseURI));
            events.onmessage = this.load.bind(this);
        }
        window.dispatchEvent(new Event("assets-requested"));
        void this.loadAssets();
        void this.load();
    }

    // One clause per line; a clause after ";" starts a new sentence.
    private hint(description: string) {
        return description
            .split(/(?<=[,;])\s+/)
            .map((clause, index, clauses) => clauses[index - 1]?.endsWith(";") ? clause.charAt(0).toUpperCase() + clause.slice(1) : clause).join("\n");
    }

    private async loadAssets() {
        try {
            const list = window.assets ? await window.assets.list()
                : await (await fetch(new URL("./api/assets/list", document.baseURI))).json() as AssetsList;
            this.assets ??= list;
            this.paint();
        } catch (error) {
            console.error("Scenarios assets:", error);
        }
    }

    private async load() {
        try {
            const text = this.widget ? await this.widget.scenarios()
                : await (await fetch(new URL("./api/scenarios/", document.baseURI))).text();
            const { scenario = [] } = parse(text) as { scenario?: ScenarioHypothesis[] };
            this.hypotheses = scenario;
            this.loaded = true;
            this.paint();
        } catch (error) {
            console.error("Scenarios:", error);
        }
    }

    private paint() {
        if (!this.assets || !this.loaded) return;
        this.revealStart ??= performance.now();
        const elapsed = performance.now() - this.revealStart;
        const rows: HTMLElement[] = [];
        this.hypotheses.forEach((hypothesis, index) => {
            const asset = this.assets!.assets.find(asset => asset.id === hypothesis.asset);
            if (hypothesis.asset && !asset) return;
            const row = this.row(asset, index);
            const delay = rows.length * 60 - elapsed;
            if (delay > -600) {
                row.dataset.reveal = "true";
                row.style.setProperty("--reveal-delay", `${delay}ms`);
            }
            rows.push(row);
        });
        this.container.querySelector("[data-scenarios-list]")!.replaceChildren(...rows);
        this.container.querySelector(".scenarios-widget")!.setAttribute("aria-busy", "false");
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
            const info = row.querySelector<HTMLButtonElement>("[data-scenario-info]")!;
            if (hypothesis.description) {
                info.hidden = false;
                info.dataset.tooltip = this.hint(hypothesis.description);
                info.setAttribute("aria-label", `About ${name}`);
                renderIcons(info);
            }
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