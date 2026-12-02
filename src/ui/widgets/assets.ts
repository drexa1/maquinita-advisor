import type {Asset, AssetsAPI, AssetsConfig} from "../../types/assets.js";

const number = new Intl.NumberFormat("en-GB", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const percent = new Intl.NumberFormat("en-GB", {style: "percent", maximumFractionDigits: 1});
const tinyPercent = new Intl.NumberFormat("en-GB", {style: "percent", minimumSignificantDigits: 2, maximumSignificantDigits: 2});

const assetIcons: Record<string, string> = {
    "CASH": "cash",
    "ACC": "acc",
    "DIST": "dist",
    "BONDS": "bonds",
    "CRYPTO": "crypto",
    "CRYPTO:BTC": "bitcoin",
    "CRYPTO:ETH": "ethereum",
};

export default function render(container: HTMLElement) {
    new AssetsWidget(container);
}

class AssetsWidget {
    private config!: AssetsConfig;
    private selectedId = "";
    private draggedId = "";
    private sortColumn = "";
    private sortDirection = 1;
    private readonly api: AssetsAPI = window.assets ?? {
        load: () => assetAction("", undefined, "GET"),
        reorder: ids => assetAction("order", ids),
        manage: () => assetAction("open"),
        onChange: listener => {
            const events = new EventSource(new URL("./api/assets/events", document.baseURI));
            events.onmessage = listener;
            return () => events.close();
        },
    };
    private readonly rows: HTMLTableSectionElement;
    private readonly menu: HTMLElement;
    private readonly status: HTMLElement;
    private readonly tooltip: HTMLElement;

    constructor(private readonly container: HTMLElement) {
        this.rows = container.querySelector("tbody")!;
        this.menu = container.querySelector("[data-assets-menu]")!;
        this.status = container.querySelector("[data-assets-status]")!;
        this.tooltip = container.querySelector("[role='tooltip']")!;
        this.setPrivacy(localStorage.getItem("assets.valuesHidden") === "true");
        container.addEventListener("click", this.click.bind(this));
        container.addEventListener("dragstart", this.dragStart.bind(this));
        container.addEventListener("dragover", this.dragOver.bind(this));
        container.addEventListener("drop", this.drop.bind(this));
        container.addEventListener("dragend", this.dragEnd.bind(this));
        container.addEventListener("pointerover", this.showTooltip.bind(this));
        container.addEventListener("focusin", this.showTooltip.bind(this));
        container.addEventListener("pointerout", this.hideTooltip.bind(this));
        container.addEventListener("focusout", this.hideTooltip.bind(this));
        container.querySelector(".assets-table-wrap")!.addEventListener("scroll", this.hideTooltip.bind(this));
        new ResizeObserver(this.fitNames.bind(this)).observe(this.rows);
        document.addEventListener("click", event => {
            if (!(event.target as Element).closest("[data-assets-menu], [data-reorder]"))
                this.menu.hidden = true;
        });
        document.addEventListener("keydown", this.closeOnEscape.bind(this));
        window.addEventListener("focus", this.load.bind(this));
        window.setInterval(this.load.bind(this), 24 * 60 * 60 * 1000);
        this.api.onChange(this.load.bind(this));
        void this.load();
    }

    private async load() {
        try {
            this.config = await this.api.load();
            this.paint();
            this.showError("");
        } catch (error) {
            this.showError(error);
        }
    }

    private paint() {
        const eur = this.config.assets.reduce((sum, asset) => sum + asset.value / (asset.currency === "PLN" ? this.config.exchangeRate.eur_pln : 1), 0);
        this.container.querySelector("[data-total-eur]")!.textContent = number.format(eur);
        this.container.querySelector("[data-total-pln]")!.textContent = number.format(eur * this.config.exchangeRate.eur_pln);
        const assets = this.sortColumn ? [...this.config.assets].sort(this.compare.bind(this)) : this.config.assets;
        this.rows.replaceChildren(...assets.map(this.row.bind(this, eur)));
        this.fitNames();
        this.container.querySelectorAll<HTMLButtonElement>("[data-sort]").forEach(button => {
            button.parentElement!.setAttribute("aria-sort", button.dataset.sort === this.sortColumn ? this.sortDirection === 1 ? "ascending" : "descending" : "none");
        });
        this.container.querySelector("[data-assets-exchange-rate]")!.textContent = `1 EUR = ${this.config.exchangeRate.eur_pln} PLN`;
    }

    private fitNames() {
        this.rows.querySelectorAll<HTMLElement>("[data-name]").forEach(name => {
            name.textContent = name.dataset.tooltip!;
            const words = name.textContent.split(/\s+/);
            while (name.scrollWidth > name.clientWidth && words.length) {
                words.pop();
                name.textContent = `${words.join(" ")}...`;
            }
        });
    }

    private compare(a: Asset, b: Asset) {
        const left = this.sortValue(a);
        const right = this.sortValue(b);
        return this.sortDirection * (typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right));
    }

    private sortValue(asset: Asset) {
        switch (this.sortColumn) {
            case "name": return asset.name;
            case "type": return asset.type;
            default: return asset.value / (asset.currency === "PLN" ? this.config.exchangeRate.eur_pln : 1);
        }
    }

    private row(total: number, asset: Asset) {
        const row = (this.container.querySelector("template")! as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLTableRowElement;
        row.dataset.assetId = asset.id;
        row.querySelector("[data-name]")!.textContent = asset.name;
        row.querySelector<HTMLElement>("[data-name]")!.dataset.tooltip = asset.name;
        row.querySelector("[data-account]")!.textContent = asset.account;
        const type = row.querySelector<HTMLElement>("[data-type]")!;
        type.textContent = asset.type;
        type.dataset.type = asset.type;
        const symbol = row.querySelector<HTMLElement>("[data-symbol]")!;
        symbol.dataset.type = asset.type;
        symbol.dataset.icon = assetIcons[`${asset.type}:${asset.symbol?.toUpperCase()}`] ?? assetIcons[asset.type];
        symbol.querySelector("use")!.setAttribute("href", `#asset-icon-${symbol.dataset.icon}`);
        row.querySelector("[data-value]")!.textContent = number.format(asset.value);
        row.querySelector("[data-currency]")!.textContent = asset.currency;
        row.querySelector("[data-weight]")!.textContent = weight(total ? asset.value / (asset.currency === "PLN" ? this.config.exchangeRate.eur_pln : 1) / total : 0);
        const handle = row.querySelector<HTMLButtonElement>("[data-reorder]")!;
        handle.dataset.reorder = asset.id;
        handle.setAttribute("aria-label", `Reorder ${asset.name}`);
        return row;
    }

    private setPrivacy(hidden: boolean) {
        this.container.dataset.valuesHidden = String(hidden);
        const button = this.container.querySelector<HTMLButtonElement>("[data-assets-privacy]")!;
        button.setAttribute("aria-pressed", String(hidden));
        button.dataset.tooltip = hidden ? "Show asset values" : "Hide asset values";
        button.setAttribute("aria-label", button.dataset.tooltip);
    }

    private showTooltip(event: Event) {
        const target = (event.target as Element).closest<HTMLElement>("[data-tooltip]");
        if (!target) return;
        this.tooltip.textContent = target.dataset.tooltip!;
        this.tooltip.hidden = false;
        target.setAttribute("aria-describedby", this.tooltip.id);
        const rect = target.getBoundingClientRect();
        this.tooltip.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - this.tooltip.offsetWidth - 8))}px`;
        this.tooltip.style.top = `${rect.bottom + this.tooltip.offsetHeight + 14 < innerHeight ? rect.bottom + 6 : rect.top - this.tooltip.offsetHeight - 6}px`;
    }

    private hideTooltip() {
        this.tooltip.hidden = true;
        this.container.querySelector("[aria-describedby='assets-tooltip']")?.removeAttribute("aria-describedby");
    }

    private async click(event: MouseEvent) {
        const button = (event.target as Element).closest<HTMLButtonElement>("button");
        if (!button) return;
        this.hideTooltip();
        if (button.hasAttribute("data-sort")) {
            const column = button.dataset.sort!;
            if (column !== this.sortColumn) {
                this.sortColumn = column;
                this.sortDirection = 1;
            } else if (this.sortDirection === 1) {
                this.sortDirection = -1;
            } else {
                this.sortColumn = "";
            }
            this.menu.hidden = true;
            this.paint();
        } else if (button.hasAttribute("data-assets-privacy")) {
            const hidden = this.container.dataset.valuesHidden !== "true";
            this.setPrivacy(hidden);
            localStorage.setItem("assets.valuesHidden", String(hidden));
        } else if (button.hasAttribute("data-reorder")) {
            this.selectedId = button.dataset.reorder!;
            const index = Array.from(this.rows.rows).findIndex(row => row.dataset.assetId === this.selectedId);
            this.menu.querySelector<HTMLButtonElement>("[data-move='-1']")!.disabled = index === 0;
            this.menu.querySelector<HTMLButtonElement>("[data-move='1']")!.disabled = index === this.config.assets.length - 1;
            const rect = button.getBoundingClientRect();
            this.menu.style.left = `${Math.max(8, rect.right - 130)}px`;
            this.menu.style.top = `${Math.min(innerHeight - 80, rect.bottom + 3)}px`;
            this.menu.hidden = false;
            this.menu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
        } else if (button.hasAttribute("data-move")) {
            const ids = Array.from(this.rows.rows, row => row.dataset.assetId!);
            const from = ids.indexOf(this.selectedId);
            ids.splice(from, 1);
            ids.splice(from + Number(button.dataset.move), 0, this.selectedId);
            this.menu.hidden = true;
            await this.saveOrder(ids);
        } else if (button.hasAttribute("data-assets-manage")) {
            try {
                await this.api.manage();
                this.showError("");
            } catch (error) {
                this.showError(error);
            }
        }
    }

    private async saveOrder(ids: string[]) {
        try {
            this.config = await this.api.reorder(ids);
            this.sortColumn = "";
            this.paint();
            this.showError("");
        } catch (error) {
            this.showError(error);
        }
    }

    private closeOnEscape(event: KeyboardEvent) {
        if (event.key === "Escape") {
            this.menu.hidden = true;
            this.hideTooltip();
        }
    }

    private dragStart(event: DragEvent) {
        const handle = (event.target as Element).closest<HTMLElement>("[data-reorder]");
        if (!handle) return;
        this.draggedId = handle.dataset.reorder!;
        event.dataTransfer!.setData("text/plain", this.draggedId);
        event.dataTransfer!.effectAllowed = "move";
        this.menu.hidden = true;
        this.hideTooltip();
    }

    private dragOver(event: DragEvent) {
        const row = (event.target as Element).closest<HTMLTableRowElement>("tr[data-asset-id]");
        if (!row || !this.draggedId) return;
        event.preventDefault();
        this.dragEnd();
        row.classList.add("assets-drop-target");
    }

    private async drop(event: DragEvent) {
        const row = (event.target as Element).closest<HTMLTableRowElement>("tr[data-asset-id]");
        if (!row || !this.draggedId) return;
        event.preventDefault();
        const ids = Array.from(this.rows.rows, row => row.dataset.assetId!);
        const target = ids.indexOf(row.dataset.assetId!);
        ids.splice(ids.indexOf(this.draggedId), 1);
        ids.splice(target, 0, this.draggedId);
        this.draggedId = "";
        this.dragEnd();
        await this.saveOrder(ids);
    }

    private dragEnd(event?: DragEvent) {
        if (event) this.draggedId = "";
        this.rows.querySelectorAll(".assets-drop-target").forEach(row => row.classList.remove("assets-drop-target"));
    }

    private showError(error: unknown) {
        this.status.textContent = error instanceof Error ? error.message : String(error);
        this.status.hidden = !error;
    }
}

function weight(value: number) {
    return value !== 0 && Math.abs(value) < 0.0005
        ? tinyPercent.format(value)
        : percent.format(value);
}

async function assetAction(action: string, ids?: string[], method = "POST") {
    const response = await fetch(new URL(`./api/assets/${action}`, document.baseURI), {
        method,
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(ids),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
}