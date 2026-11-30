import {screen} from "electron";
import type {BrowserWindow, Point} from "electron";
import type {WidgetConfig} from "./types/global";
import {getWindowBounds} from "./layout";

// Electron sizes use DIPs, margins are physical pixels on Windows.
// Position the visible frame directly so scaling and invisible resize borders don't add gaps.
export function positionWindowInPixels(window: BrowserWindow, config: WidgetConfig, scale: number, position?: Point) {
    const koffi: typeof import("koffi") = require("koffi");
    const user32 = koffi.load("user32.dll");
    const dwm = koffi.load("dwmapi.dll");
    const rectangle = koffi.struct({left: "long", top: "long", right: "long", bottom: "long"});
    const monitorInfo = koffi.struct({size: "uint32_t", monitor: rectangle, work: rectangle, flags: "uint32_t"});
    const getMonitor = user32.func("void * __stdcall MonitorFromWindow(void *hwnd, uint32_t flags)");
    const getMonitorInfo = user32.func("__stdcall", "GetMonitorInfoW", "int", ["void *", koffi.inout(koffi.pointer(monitorInfo))]);
    const getRect = user32.func("__stdcall", "GetWindowRect", "int", ["void *", koffi.out(koffi.pointer(rectangle))]);
    const getVisibleRect = dwm.func("__stdcall", "DwmGetWindowAttribute", "long", ["void *", "uint32_t", koffi.out(koffi.pointer(rectangle)), "uint32_t"]);
    const setPosition = user32.func("int __stdcall SetWindowPos(void *hwnd, void *after, int x, int y, int width, int height, uint32_t flags)");
    const handle = window.getNativeWindowHandle();
    const hwnd = handle.length === 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
    const info = {size: koffi.sizeof(monitorInfo), monitor: {left: 0, top: 0, right: 0, bottom: 0}, work: {left: 0, top: 0, right: 0, bottom: 0}, flags: 0};
    if (!getMonitorInfo(getMonitor(hwnd, 2), info)) return;
    const area = {x: info.work.left, y: info.work.top, width: info.work.right - info.work.left, height: info.work.bottom - info.work.top};
    const target = getWindowBounds(area, {...config, width: config.width * scale, height: config.height * scale},
        position ? screen.dipToScreenPoint(position) : undefined);
    for (let attempt = 0; attempt < 2; attempt++) {
        const outer = {left: 0, top: 0, right: 0, bottom: 0};
        const visible = {...outer};
        if (!getRect(hwnd, outer) || getVisibleRect(hwnd, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, visible, 16) < 0) return;
        if (visible.left === target.x && visible.top === target.y &&
            visible.right - visible.left === target.width && visible.bottom - visible.top === target.height) return;
        if (!setPosition(hwnd, null, target.x + outer.left - visible.left, target.y + outer.top - visible.top,
            target.width + outer.right - outer.left - (visible.right - visible.left),
            target.height + outer.bottom - outer.top - (visible.bottom - visible.top), 0x0014 /* NOZORDER | NOACTIVATE */)) return;
    }
}