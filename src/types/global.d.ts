export type WindowAction = "lock" | "pin" | "minimize" | "maximize" | "close";
export type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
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
    resize(phase: "start" | "move" | "end", edge?: ResizeEdge, delta?: {x: number; y: number}): void;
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
