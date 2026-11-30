import {nativeTheme} from "electron";
import type {BrowserWindow} from "electron";

// Keep only the frame's appearance active, keyboard focus stays with the user's app.
export function keepAcrylicActive(window: BrowserWindow) {
    const koffi: typeof import("koffi") = require("koffi");
    const user32 = koffi.load("user32.dll");
    const dwm = koffi.load("dwmapi.dll");
    const defaultWindowProc = user32.func("intptr_t __stdcall DefWindowProcW(void *hwnd, uint32_t message, uintptr_t wparam, intptr_t lparam)");
    const setAttribute = dwm.func("long __stdcall DwmSetWindowAttribute(void *hwnd, uint32_t attribute, uint32_t *value, uint32_t size)");
    const handle = window.getNativeWindowHandle();
    const hwnd = handle.length === 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
    let pending: NodeJS.Immediate | undefined;
    let warned = false;

    function apply() {
        if (window.isDestroyed()) return;
        defaultWindowProc(hwnd, 0x0086 /* WM_NCACTIVATE */, 1, 0);
        // Hide the outline while retaining WS_THICKFRAME for native snapping.
        const result = setAttribute(hwnd, 34 /* DWMWA_BORDER_COLOR */, [0xfffffffe /* DWMWA_COLOR_NONE */], 4);
        if (result < 0 && !warned) {
            warned = true;
            console.warn("Could not hide the acrylic window border:", result);
        }
    }

    function schedule() {
        // Run after Electron and Windows finish their activation/theme handling.
        if (pending) return;
        pending = setImmediate(() => {
            pending = undefined;
            apply();
        });
    }
    apply();
    window.on("show", schedule);
    window.on("focus", schedule);
    window.on("blur", schedule);
    window.on("restore", schedule);
    window.on("maximize", schedule);
    window.on("unmaximize", schedule);
    window.hookWindowMessage(0x0006 /* WM_ACTIVATE */, schedule);
    window.hookWindowMessage(0x0086 /* WM_NCACTIVATE */, schedule);
    window.hookWindowMessage(0x031a /* WM_THEMECHANGED */, schedule);
    window.hookWindowMessage(0x031e /* WM_DWMCOMPOSITIONCHANGED */, schedule);
    nativeTheme.on("updated", schedule);
    window.once("closed", () => {
        if (pending) clearImmediate(pending);
        nativeTheme.removeListener("updated", schedule);
    });
}
