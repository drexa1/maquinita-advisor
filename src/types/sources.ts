export interface SourcesConfig {
    history: Record<string, string>;
    schedule: {
        interval_hours: number;
        retry_minutes: number
    };
    signals: Source[];
}

export interface Source {
    id: string;
    region: "US" | "EU" | "GLOBAL";
    category: string;
    name: string;
    frequency: string;
    provider?: string;
    format?: string;
    headers?: Record<string, string>;
    range?: string[];
    url?: string;
    vintage_url?: string;
    vintage_pattern?: string;
    vintage_from?: string;
    vintage_calculation?: string;
    from?: string;
    available_from?: string;
    inputs?: string[];
    calculation?: string;
}