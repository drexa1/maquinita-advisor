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
            widget?: WidgetAPI;
            trayMenu: TrayMenuAPI;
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
            macroRadar(): Promise<{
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
        macroOutlook(): Promise<{
            history: Awaited<ReturnType<Window["metrics"]["macroRadar"]>>;
            forecasts: {
                id: string;
                issued: string;
                created: string;
                model: string;
                backtest: boolean;
                origin: Awaited<ReturnType<Window["metrics"]["macroRadar"]>>[number];
                training: { from: string; to: string; observations: number };
                points: {
                    date: string;
                    growthGap: number;
                    inflationGap: number;
                    x: number;
                    y: number;
                    regime: string;
                    probabilities: number[];
                    covariance: number[][];
                    radius: number;
                    drivers: number[][];
                }[];
                observed: {
                    date: string;
                    regime: string;
                    growthGap: number;
                    inflationGap: number;
                    x: number;
                    y: number;
                    inside: boolean;
                    distance: number;
                }[];
                transition: { probability: number; from: string; to: string } | null;
            }[];
        }>;
    }
}