export type { Window };
export type WindowAction = "lock" | "minimize" | "maximize" | "close";
export type TrayMenuAction = "show" | "hide" | "quit" | "dismiss";
import type { Region } from "./macro-regime";
import type { MacroRegime } from "./macro-regime";
import type { CategoryReading } from "./categories";
import type { EvidenceItem, NarrativeMap } from "./evidence";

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
    scenarios(): Promise<string>;
    onScenariosChange(listener: () => void): () => void;
    state(): Promise<WidgetState>;
    control(action: WindowAction): Promise<WidgetState>;
    onStateChange(listener: (state: WidgetState) => void): () => void;
}

declare global {
    // noinspection JSUnusedGlobalSymbols
    interface Window {
        platform?: string;
        widget?: WidgetAPI;
        trayMenu: TrayMenuAPI;
        metrics: {
            list(): Promise<Record<string, string | number | null>[]>;
            status(): Promise<{
                busy: boolean;
                sources: Record<string, string | number | null>[];
            }>;
            series(id: string, from?: string, to?: string, asOf?: string): Promise<{
                date: string;
                value?: number;
                status?: string;
                fetched_at?: string;
                vintage_date?: string;
            }[]>;
            onChange(listener: (series: string[]) => void): () => void;
            evidenceTape(limit?: number, region?: Region): Promise<EvidenceItem[]>;
            narratives(): Promise<NarrativeMap>;
            categories(region?: Region): Promise<CategoryReading[]>;
            macroRadar(region?: Region): Promise<{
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
                regime: MacroRegime;
            }[]>;
            macroOutlook(model?: string, lookAhead?: number, region?: Region): Promise<{
                model?: string;
                models: {
                    id: string;
                    name: string;
                    description: string;
                    validation: {
                        n: number;
                        brier: number | null;
                        accuracy: number | null;
                        from?: string;
                        to?: string
                    };
                    test: {
                        n: number;
                        brier: number | null;
                        accuracy: number | null;
                        from?: string;
                        to?: string
                    };
                }[];
                history: Awaited<ReturnType<Window["metrics"]["macroRadar"]>>;
                forecasts: {
                    id: string;
                    issued: string;
                    created: string;
                    model: string;
                    backtest: boolean;
                    matrix?: number[][];
                    origin: Awaited<ReturnType<Window["metrics"]["macroRadar"]>>[number];
                    training: { from: string; to: string; observations: number };
                    points: {
                        date: string;
                        growthGap: number;
                        inflationGap: number;
                        x: number;
                        y: number;
                        regime: MacroRegime;
                        probabilities: number[];
                        covariance: number[][];
                        radius: number;
                        drivers: number[][];
                    }[];
                    observed: {
                        date: string;
                        regime: MacroRegime;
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
        };
    }
}