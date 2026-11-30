export type WindowAction = "lock" | "pin" | "minimize" | "maximize" | "close";

export interface WidgetState {
    opacity: number;
    locked: boolean;
    pinned: boolean;
    maximized: boolean;
}

export interface WidgetAPI {
    state(): Promise<WidgetState>;
    control(action: WindowAction): Promise<WidgetState>;
    onStateChange(listener: (state: WidgetState) => void): () => void;
}

declare global {
    interface Window {
        widget: WidgetAPI;
    }
}