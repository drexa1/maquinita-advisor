import type { Asset, AssetsAPI, AssetsConfig } from "../../types/assets.js";

const number = new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
});
const percent = new Intl.NumberFormat("en-GB", {
    style: "percent",
    maximumFractionDigits: 1
});
const tinyPercent = new Intl.NumberFormat("en-GB", {
    style: "percent",
    minimumSignificantDigits: 2,
    maximumSignificantDigits: 2
});
const rateNumber = new Intl.NumberFormat("en-GB", { maximumSignificantDigits: 6 });

const assetIcons: Record<string, string> = {
    "CASH": "cash",
    "ACC": "acc",
    "DIST": "dist",
    "BONDS": "bonds",
    "CRYPTO": "crypto",
    "STOCK": "stock",
    "COMM": "commodity",
    "PENS": "pension",
    "RS": "property",
    "OTHER": "other",
    "CRYPTO:BTC": "bitcoin",
    "CRYPTO:ETH": "ethereum",
};

// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    new AssetsWidget(container);
}

class AssetsWidget {
    private config!: AssetsConfig;
    private selectedId?: string;
    private draggedId?: string;
    private sortColumn?: string;
    private sortDirection = 1;
    private total = 0;
    private currency = window.localStorage.getItem("assets.currency") ?? undefined;
    private disabled = new Set<string>(JSON.parse(window.localStorage.getItem("assets.disabled") ?? "[]"));
    private readonly api: AssetsAPI = window.assets ?? {
        list: () => assetAction("list", undefined, "GET"),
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

    constructor(private readonly container: HTMLElement) {
        this.rows = container.querySelector("tbody")!;
        this.menu = container.querySelector("[data-assets-menu]")!;
        this.setPrivacy(window.localStorage.getItem("assets.valuesHidden") === "true");
        container.addEventListener("click", this.click.bind(this));
        container.addEventListener("dragstart", this.dragStart.bind(this));
        container.addEventListener("dragover", this.dragOver.bind(this));
        container.addEventListener("drop", this.drop.bind(this));
        container.addEventListener("dragend", this.dragEnd.bind(this));
        new ResizeObserver(this.fitNames.bind(this)).observe(this.rows);
        document.addEventListener("click", event => {
            if (!(event.target as Element).closest("[data-assets-menu], [data-reorder]"))
                this.menu.hidden = true;
        });
        document.addEventListener("keydown", this.closeOnEscape.bind(this));
        window.addEventListener("focus", this.load.bind(this));
        window.setInterval(this.load.bind(this), 24 * 60 * 60 * 1000);
        this.api.onChange(this.load.bind(this));
        window.addEventListener("assets-requested", this.publish.bind(this));
        void this.load();
    }

    private async load() {
        try {
            this.config = await this.api.load();
            this.paint();
        } catch (error) {
            console.error("Assets:", error);
        }
    }

    private paint() {
        this.total = this.config.assets.filter(asset => !this.disabled.has(asset.id))
            .reduce((sum, asset) => sum + asset.value * this.config.exchangeRate.rates[asset.currency], 0);
        if (this.currency === undefined || !this.config.currencies.includes(this.currency)) this.currency = this.config.currencies[0];
        this.container.querySelector("[data-total-currencies]")!.replaceChildren(...this.config.currencies.map(currency => {
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.totalCurrency = currency;
            button.textContent = currency;
            button.setAttribute("aria-label", `Show total in ${currency}`);
            return button;
        }));
        this.paintTotal();
        const assets = this.sortColumn ? [...this.config.assets].sort(this.compare.bind(this)) : this.config.assets;
        this.rows.replaceChildren(...assets.map(this.row.bind(this, this.total)));
        this.fitNames();
        this.container.querySelectorAll<HTMLButtonElement>("[data-sort]").forEach(button => {
            let order = "none";
            if (button.dataset.sort === this.sortColumn) order = this.sortDirection === 1 ? "ascending" : "descending";
            button.parentElement!.setAttribute("aria-sort", order);
        });
    }

    private paintTotal() {
        const rates = this.config.exchangeRate.rates;
        this.container.querySelector("[data-total]")!.textContent = number.format(this.total / rates[this.currency!]);
        this.container.querySelectorAll<HTMLButtonElement>("[data-total-currency]").forEach(button => {
            button.setAttribute("aria-pressed", String(button.dataset.totalCurrency === this.currency));
        });
        const comparisons = this.config.currencies.filter(currency => currency !== this.currency)
            .map(currency => `${rateNumber.format(rates[this.currency!] / rates[currency])} ${currency}`);
        this.container.querySelector("[data-assets-exchange-rate]")!.textContent = comparisons.length
            ? `1 ${this.currency} = ${comparisons.join(" · ")}` : "";
        this.publish();
    }

    private publish() {
        if (!this.config) return;
        window.dispatchEvent(new CustomEvent("assets-updated", { detail: {
            config: this.config,
            currency: this.currency,
            disabled: [...this.disabled],
            hidden: this.container.dataset.valuesHidden === "true"
        } }));
    }

    private fitNames() {
        this.rows.querySelectorAll<HTMLElement>("[data-name]").forEach(name => {
            name.textContent = name.dataset.name!;
            const words = name.textContent.split(/\s+/);
            while (name.scrollWidth > name.clientWidth && words.length) {
                words.pop();
                name.textContent = `${words.join(" ")}...`;
            }
            if (name.textContent !== name.dataset.name)
                name.dataset.tooltip = name.dataset.name;
            else
                delete name.dataset.tooltip;
        });
    }

    private compare(a: Asset, b: Asset) {
        const left = this.sortValue(a);
        const right = this.sortValue(b);
        return this.sortDirection * (typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right));
    }

    private sortValue(asset: Asset) {
        switch (this.sortColumn) {
            case "name":
                return asset.name;
            case "type":
                return asset.type;
            default:
                return asset.value * this.config.exchangeRate.rates[asset.currency];
        }
    }

    private row(total: number, asset: Asset) {
        const row = (this.container.querySelector("template")! as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLTableRowElement;
        row.dataset.assetId = asset.id;
        const disabled = this.disabled.has(asset.id);
        row.dataset.disabled = String(disabled);
        const toggle = row.querySelector<HTMLButtonElement>("[data-toggle]")!;
        toggle.dataset.toggle = asset.id;
        toggle.dataset.tooltip = disabled ? "Include in totals" : "Exclude from totals";
        toggle.setAttribute("aria-label", `${disabled ? "Include" : "Exclude"} ${asset.name} ${disabled ? "in" : "from"} totals`);
        row.querySelector<HTMLElement>("[data-name]")!.dataset.name = asset.name;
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
        const share = total ? asset.value * this.config.exchangeRate.rates[asset.currency] / total : 0;
        row.querySelector("[data-weight]")!.textContent = disabled ? "—" : weight(share);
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
        this.publish();
    }

    private async click(event: MouseEvent) {
        const button = (event.target as Element).closest<HTMLButtonElement>("button");
        if (!button) return;
        if (button.hasAttribute("data-total-currency")) {
            this.currency = button.dataset.totalCurrency!;
            window.localStorage.setItem("assets.currency", this.currency);
            this.paintTotal();
        } else if (button.hasAttribute("data-toggle")) {
            const id = button.dataset.toggle!;
            if (!this.disabled.delete(id)) this.disabled.add(id);
            window.localStorage.setItem("assets.disabled", JSON.stringify([...this.disabled]));
            this.paint();
        } else if (button.hasAttribute("data-sort")) {
            const column = button.dataset.sort!;
            if (column !== this.sortColumn) {
                this.sortColumn = column;
                this.sortDirection = 1;
            } else if (this.sortDirection === 1) {
                this.sortDirection = -1;
            } else {
                this.sortColumn = undefined;
            }
            this.menu.hidden = true;
            this.paint();
        } else if (button.hasAttribute("data-assets-privacy")) {
            const hidden = this.container.dataset.valuesHidden !== "true";
            this.setPrivacy(hidden);
            window.localStorage.setItem("assets.valuesHidden", String(hidden));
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
            const from = ids.indexOf(this.selectedId!);
            ids.splice(from, 1);
            ids.splice(from + Number(button.dataset.move), 0, this.selectedId!);
            this.menu.hidden = true;
            await this.saveOrder(ids);
        } else if (button.hasAttribute("data-assets-manage")) {
            try {
                await this.api.manage();
            } catch (error) {
                console.error("Assets:", error);
            }
        }
    }

    private async saveOrder(ids: string[]) {
        try {
            this.config = await this.api.reorder(ids);
            this.sortColumn = undefined;
            this.paint();
        } catch (error) {
            console.error("Assets:", error);
        }
    }

    private closeOnEscape(event: KeyboardEvent) {
        if (event.key === "Escape") {
            this.menu.hidden = true;
        }
    }

    private dragStart(event: DragEvent) {
        const handle = (event.target as Element).closest<HTMLElement>("[data-reorder]");
        if (!handle) return;
        this.draggedId = handle.dataset.reorder!;
        const symbol = handle.closest("tr")!.querySelector("[data-symbol]")!;
        this.rows.style.setProperty("--drag-color", getComputedStyle(symbol).color);
        event.dataTransfer!.setData("text/plain", this.draggedId);
        event.dataTransfer!.effectAllowed = "move";
        this.menu.hidden = true;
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
        this.draggedId = undefined;
        this.dragEnd();
        await this.saveOrder(ids);
    }

    private dragEnd(event?: DragEvent) {
        if (event) this.draggedId = undefined;
        this.rows.querySelectorAll(".assets-drop-target").forEach(row => row.classList.remove("assets-drop-target"));
        if (!this.draggedId) this.rows.style.removeProperty("--drag-color");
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
}