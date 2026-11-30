import type {Point, Rectangle} from "electron";
import type {WidgetConfig} from "./types/global";

export function getWindowBounds(
    area: Rectangle,
    settings: Pick<WidgetConfig,
    "width" | "height" | "alignment" | "margin_x" | "margin_y">,
    position?: Point
): Rectangle {
    const marginX = Math.min(Math.max(0, Math.round(settings.margin_x)), Math.floor((area.width - 1) / 2));
    const marginY = Math.min(Math.max(0, Math.round(settings.margin_y)), Math.floor((area.height - 1) / 2));
    const width = Math.max(1, Math.min(Math.round(settings.width), area.width - marginX * 2));
    const height = Math.max(1, Math.min(Math.round(settings.height), area.height - marginY * 2));
    const left = area.x + marginX;
    const top = area.y + marginY;
    const spaceX = area.width - marginX * 2 - width;
    const spaceY = area.height - marginY * 2 - height;
    if (settings.alignment === "manual" && position) {
        return {
            x: Math.round(Math.max(left, Math.min(position.x, left + spaceX))),
            y: Math.round(Math.max(top, Math.min(position.y, top + spaceY))),
            width, height,
        };
    }
    const parts = settings.alignment.replaceAll("center", "middle").split("-");
    const horizontal = parts.includes("left") ? 0 : parts.includes("right") ? 1 : 0.5;
    const vertical = parts.includes("top") ? 0 : parts.includes("bottom") ? 1 : 0.5;
    return {
        x: left + Math.round(spaceX * horizontal),
        y: top + Math.round(spaceY * vertical),
        width, height,
    };
}