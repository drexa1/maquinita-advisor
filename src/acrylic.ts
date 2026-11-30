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
    const controls = koffi.load("comctl32.dll");
    const frameProcType = koffi.proto("__stdcall", null, "intptr_t", ["void *", "uint32_t", "uintptr_t", "intptr_t", "uintptr_t", "uintptr_t"]);
    const rectangle = koffi.struct({left: "long", top: "long", right: "long", bottom: "long"});
    const nextFrameProc = controls.func("intptr_t __stdcall DefSubclassProc(void *hwnd, uint32_t message, uintptr_t wparam, intptr_t lparam)");
    const setSubclass = controls.func("__stdcall", "SetWindowSubclass", "int", ["void *", koffi.pointer(frameProcType), "uintptr_t", "uintptr_t"]);
    const removeSubclass = controls.func("__stdcall", "RemoveWindowSubclass", "int", ["void *", koffi.pointer(frameProcType), "uintptr_t"]);
    const isMaximized = user32.func("int __stdcall IsZoomed(void *hwnd)");
    const updateFrame = user32.func("int __stdcall SetWindowPos(void *hwnd, void *after, int x, int y, int width, int height, uint32_t flags)");
    let subclassInstalled = false;

    const frameProc = koffi.register((handle: bigint, message: number, wparam: number | bigint, lparam: bigint) => {
        if (message === 0x0083 /* WM_NCCALCSIZE */ && wparam && !isMaximized(handle)) {
            // Electron leaves a non-client strip around the renderer.
            // At fractional DPI it shows untinted acrylic even with DWMWA_COLOR_NONE.
            // Paint the entire window while retaining the native resize and snap styles.
            const proposed = koffi.decode(lparam, rectangle);
            nextFrameProc(handle, message, wparam, lparam);
            koffi.encode(lparam, rectangle, proposed);
            return 0;
        }
        if (message === 0x0082 /* WM_NCDESTROY */) {
            removeSubclass(handle, frameProc, 1);
            subclassInstalled = false;
        }
        return nextFrameProc(handle, message, wparam, lparam);
    }, koffi.pointer(frameProcType));
    subclassInstalled = Boolean(setSubclass(hwnd, frameProc, 1, 0));
    if (subclassInstalled) {
        updateFrame(hwnd, null, 0, 0, 0, 0, 0x0037 /* FRAMECHANGED | NOMOVE | NOSIZE | NOZORDER | NOACTIVATE */);
    } else {
        console.warn("Could not remove the native frame insets");
    }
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
        if (subclassInstalled) removeSubclass(hwnd, frameProc, 1);
        // The closed event can run inside the native callback; release it after return.
        setImmediate(() => koffi.unregister(frameProc));
    });
}
