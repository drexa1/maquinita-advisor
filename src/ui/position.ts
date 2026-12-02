import { type Rectangle, screen } from "electron";
import type { BrowserWindow, Point } from "electron";
import type { WidgetConfig } from "../types/global";

// Position the visible frame directly so scaling and invisible resize borders don't add gaps.
export function positionWindowInPixels(window: BrowserWindow, config: WidgetConfig, scale: number, position?: Point) {
    const koffi: typeof import("koffi") = require("koffi");
    const user32 = koffi.load("user32.dll");
    const dwm = koffi.load("dwmapi.dll");
    const rectangle = koffi.struct({
        left: "long",
        top: "long",
        right: "long",
        bottom: "long"
    });
    const monitorInfo = koffi.struct({
        size: "uint32_t",
        monitor: rectangle,
        work: rectangle,
        flags: "uint32_t"
    });
    const getMonitor = user32.func("void * __stdcall MonitorFromWindow(void *hwnd, uint32_t flags)");
    const getMonitorInfo = user32.func("__stdcall", "GetMonitorInfoW", "int", ["void *", koffi.inout(koffi.pointer(monitorInfo))]);
    const getRect = user32.func("__stdcall", "GetWindowRect", "int", ["void *", koffi.out(koffi.pointer(rectangle))]);
    const getVisibleRect = dwm.func("__stdcall", "DwmGetWindowAttribute", "long", ["void *", "uint32_t", koffi.out(koffi.pointer(rectangle)), "uint32_t"]);
    const setPosition = user32.func("int __stdcall SetWindowPos(void *hwnd, void *after, int x, int y, int width, int height, uint32_t flags)");
    const handle = window.getNativeWindowHandle();
    const hwnd = handle.length === 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
    const info = {
        size: koffi.sizeof(monitorInfo),
        monitor: {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0
        },
        work: {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0
        },
        flags: 0
    };
    if (!getMonitorInfo(getMonitor(hwnd, 2), info)) return;
    const area = {
        x: info.work.left,
        y: info.work.top,
        width: info.work.right - info.work.left,
        height: info.work.bottom - info.work.top
    };
    const target = getWindowBounds(area, {
        ...config,
        width: config.width * scale,
        height: config.height * scale
    },
        position ? screen.dipToScreenPoint(position) : undefined);
    for (let attempt = 0; attempt < 2; attempt++) {
        const outer = {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0
        };
        const visible = { ...outer };
        if (!getRect(hwnd, outer) || getVisibleRect(hwnd, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, visible, 16) < 0) return;
        if (visible.left === target.x && visible.top === target.y &&
            visible.right - visible.left === target.width && visible.bottom - visible.top === target.height) return;
        if (!setPosition(hwnd, null, target.x + outer.left - visible.left, target.y + outer.top - visible.top,
            target.width + outer.right - outer.left - (visible.right - visible.left),
            target.height + outer.bottom - outer.top - (visible.bottom - visible.top), 0x0014 /* NOZORDER | NOACTIVATE */)) return;
    }
}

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
            width,
            height,
        };
    }
    const parts = settings.alignment.replaceAll("center", "middle").split("-");
    const horizontal = parts.includes("left") ? 0 : parts.includes("right") ? 1 : 0.5;
    const vertical = parts.includes("top") ? 0 : parts.includes("bottom") ? 1 : 0.5;
    return {
        x: left + Math.round(spaceX * horizontal),
        y: top + Math.round(spaceY * vertical),
        width,
        height,
    };
}