import type { AssetType } from "./assets.js";

export interface ScenarioHypothesis {
    asset?: string;
    id?: string;
    name?: string;
    description?: string;
    color?: string;
    group?: string;
    monthly_contribution?: number;
    enabled?: boolean;
    duration_months?: number;
    shock_months?: number;
    shocks?: Partial<Record<AssetType, number>>;
    return_shifts?: Partial<Record<AssetType, number>>;
    asset_return_shifts?: Record<string, number>;
    inflation_shift?: number;
}