export interface WidgetPreferences {
    opacity: number;
    pinned: boolean;
    frosted: boolean;
    supportsFrost: boolean;
}

export interface WidgetAPI {
    preferences(): Promise<WidgetPreferences>;
    update(preferences: Partial<Omit<WidgetPreferences, "supportsFrost">>): Promise<WidgetPreferences>;
    minimize(): void;
    close(): void;
}

declare global {
    interface Window {
        widget: WidgetAPI;
    }
}