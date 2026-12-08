export type Fusion = "zscore" | "mean";

export interface CategoriesConfig {
    categories: string[];
    metrics: MetricConfig[];
}

export interface MetricConfig {
    region: "US" | "EU";
    category: string;
    fuse?: Fusion;
    unit?: string;
    series: {
        id: string;
        transform?: "yoy";
        invert?: boolean;
    }[];
}

export interface CategoryReading {
    category: string;
    fuse?: Fusion;
    unit: string;
    series: {
        id: string;
        name: string;
        transform?: "yoy";
        invert?: boolean;
    }[];
    points: { date: string; value: number }[];
}