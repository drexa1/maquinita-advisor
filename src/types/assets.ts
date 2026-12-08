export const assetTypes = ["CASH", "ACC", "DIST", "CRYPTO", "BONDS", "STOCK", "COMM", "PENS", "RS", "OTHER"] as const;
export type AssetType = typeof assetTypes[number];

export interface Asset {
    id: string;
    name: string;
    symbol?: string;
    price_source?: string;
    type: AssetType;
    currency: string;
    account: string;
    monthly_contribution?: number;
    value: number;
    units?: number;
    price?: number;
    price_currency?: string;
    entry_price?: number;
    profit?: number;
    return_percent?: number;
}

export interface AssetsConfig {
    currencies: string[];
    exchangeRate: {
        rates: Record<string, number>;
        date: string;
        source: string;
    };
    assets: Asset[];
}

export type AssetsList = Pick<AssetsConfig, "assets" | "currencies">;

export interface AssetsAPI {
    list(): Promise<AssetsList>;
    load(): Promise<AssetsConfig>;
    reorder(ids: string[]): Promise<AssetsConfig>;
    manage(): Promise<void>;
    onChange(listener: () => void): () => void;
}

declare global {
    // noinspection JSUnusedGlobalSymbols
    interface Window {
        assets?: AssetsAPI;
    }
}