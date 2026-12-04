export type { Window };
export type WindowAction = "lock" | "minimize" | "maximize" | "close";
export type TrayMenuAction = "show" | "hide" | "quit" | "dismiss";

export interface TrayMenuAPI {
    choose(action: TrayMenuAction): void;
}

export interface WidgetConfig {
    width: number;
    height: number;
    alignment: string;
    margin_x: number;
    margin_y: number;
    opacity: number;
    frosted: boolean;
    maximized: boolean;
    locked: boolean;
}

export interface WidgetState {
    opacity: number;
    locked: boolean;
    maximized: boolean;
    nativeSnap: boolean;
}

export interface WidgetAPI {
    layout(): Promise<string>;
    state(): Promise<WidgetState>;
    control(action: WindowAction): Promise<WidgetState>;
    onStateChange(listener: (state: WidgetState) => void): () => void;
}

declare global {
    // noinspection JSUnusedGlobalSymbols
    interface Window {
        metrics: {
            list(): Promise<Record<string, string | number | null>[]>;
            status(): Promise<{
                busy: boolean;
                sources: Record<string, string | number | null>[];
            }>;
            series(id: string, from?: string, to?: string, asOf?: string): Promise<{
                date: string;
                value: number | null;
                status: string;
                fetched_at?: string;
                vintage_date?: string;
            }[]>;
            onChange(listener: (series: string[]) => void): () => void;
            macroRegime(): Promise<{
                date: string;
                period: string;
                growth: number;
                inflation: number;
                growthBenchmark: number;
                inflationBenchmark: number;
                growthSource: string;
                inflationSource: string;
                growthDate: string;
                inflationDate: string;
                growthRelease: string;
                inflationRelease: string;
                x: number;
                y: number;
                regime: string;
            }[]>;
        };
        widget?: WidgetAPI;
        trayMenu: TrayMenuAPI;
    }
}