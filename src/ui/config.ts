import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

export function watchConfig(file: string, onChange: () => void) {
    let timer: ReturnType<typeof setTimeout>;
    const watcher = fs.watch(path.dirname(file), (_event, name) => {
        if (name !== path.basename(file)) return;
        clearTimeout(timer);
        timer = setTimeout(onChange, 100);
    });
    return () => {
        clearTimeout(timer);
        watcher.close();
    };
}

// noinspection JSUnusedGlobalSymbols
export function serveConfig(file: string, request: IncomingMessage, response: ServerResponse) {
    if (request.url === "/events") {
        response.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache"
        });
        response.write(": connected\n\n");
        const stop = watchConfig(file, () => response.write("data: changed\n\n"));
        response.on("close", stop);
    } else {
        response.writeHead(200, {
            "Content-Type": "application/toml",
            "Cache-Control": "no-store"
        });
        response.end(fs.readFileSync(file, "utf8"));
    }
}