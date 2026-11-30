export type WindowAction = "lock" | "pin" | "minimize" | "maximize" | "close";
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
    pinned: boolean;
    locked: boolean;
}

export interface WidgetState {
    opacity: number;
    locked: boolean;
    pinned: boolean;
    maximized: boolean;
    nativeSnap: boolean;
}

export interface WidgetAPI {
    state(): Promise<WidgetState>;
    control(action: WindowAction): Promise<WidgetState>;
    onStateChange(listener: (state: WidgetState) => void): () => void;
}

declare global {
    interface Window {
        widget: WidgetAPI;
        trayMenu: TrayMenuAPI;
    }
}
