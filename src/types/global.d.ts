import type {AssetsAPI} from "./assets";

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
    state(): Promise<WidgetState>;
    control(action: WindowAction): Promise<WidgetState>;
    onStateChange(listener: (state: WidgetState) => void): () => void;
}

declare global {
    // noinspection JSUnusedGlobalSymbols
    interface Window {
        widget?: WidgetAPI;
        assets?: AssetsAPI;
        trayMenu: TrayMenuAPI;
    }
}