import { nativeTheme } from "electron";
import type { BrowserWindow } from "electron";

// No native window procedure calls back into JavaScript during Windows' modal move/resize and snapping loops.
export function keepAcrylicActive(window: BrowserWindow, opacity = 0.5) {
    const koffi: typeof import("koffi") = require("koffi");
    const user32 = koffi.load("user32.dll");
    const dwm = koffi.load("dwmapi.dll");
    const compositionData = koffi.struct({
        attribute: "int32_t",
        data: "void *",
        size: "size_t"
    });
    const setComposition = user32.func("__stdcall", "SetWindowCompositionAttribute", "int", ["void *", koffi.pointer(compositionData)]);
    const setAttribute = dwm.func("long __stdcall DwmSetWindowAttribute(void *hwnd, uint32_t attribute, uint32_t *value, uint32_t size)");
    const handle = window.getNativeWindowHandle();
    const hwnd = handle.length === 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
    // ACCENT_POLICY and WCA_* are Windows composition attributes, not Electron callbacks
    // ABGR tint covers the frame as well as the renderer background
    const policy = Buffer.alloc(16);
    const alpha = Math.max(1, Math.min(255, Math.round((Number.isFinite(opacity) ? opacity : 0.5) * 255)));
    // ACCENT_ENABLE_ACRYLICBLURBEHIND
    policy.writeInt32LE(4);
    policy.writeUInt32LE(2, 4);
    policy.writeUInt32LE((alpha * 0x1000000 + 0x2b2010) >>> 0, 8);
    // WCA_ACCENT_POLICY
    const acrylic = setComposition(hwnd, {
        attribute: 19,
        data: policy,
        size: policy.length
    });
    let pending: NodeJS.Immediate | undefined;
    let warned = false;

    function apply() {
        if (window.isDestroyed()) return;
        // Hide the outline while retaining WS_THICKFRAME for native snapping.
        const result = setAttribute(hwnd, 34 /* DWMWA_BORDER_COLOR */, [0xfffffffe /* DWMWA_COLOR_NONE */], 4);
        if ((!acrylic || result < 0) && !warned) {
            warned = true;
            console.warn("Could not apply native acrylic:", {
                acrylic,
                border: result
            });
        }
    }

    function schedule() {
        // Run after Electron and Windows finish their activation/theme handling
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
    window.hookWindowMessage(0x02e0 /* WM_DPICHANGED */, schedule);
    nativeTheme.on("updated", schedule);
    window.once("closed", () => {
        if (pending) clearImmediate(pending);
        nativeTheme.removeListener("updated", schedule);
    });
}