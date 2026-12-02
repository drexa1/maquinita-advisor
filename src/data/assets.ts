import fs from "node:fs";
import path from "node:path";
import {execFile} from "node:child_process";
import {parse, stringify} from "smol-toml";

import type {IncomingMessage, ServerResponse} from "node:http";
import type {AssetsConfig} from "../types/assets";

let exchangeRate: AssetsConfig["exchangeRate"] | undefined;
let exchangeRateFetchedOn: Date | undefined;

export async function loadAssets(file: string): Promise<AssetsConfig> {
    const config = parse(fs.readFileSync(file, "utf8")) as unknown as Pick<AssetsConfig, "assets">;
    return {...config, exchangeRate: await getExchangeRate()};
}

export async function reorderAssets(file: string, ids: string[]): Promise<AssetsConfig> {
    const {assets} = parse(fs.readFileSync(file, "utf8")) as unknown as Pick<AssetsConfig, "assets">;
    const byId = new Map(assets.map(asset => [asset.id, asset]));
    fs.writeFileSync(file, stringify({assets: ids.map(id => byId.get(id)!)}).trimEnd());
    return loadAssets(file);
}

export function openAssets(file: string): Promise<void> {
    const command = process.platform === "win32" ? "rundll32.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", file] : [file];
    return new Promise((resolve, reject) => execFile(command, args, {windowsHide: true}, error => error ? reject(error) : resolve()));
}

// noinspection JSUnusedGlobalSymbols
export async function serveAssets(file: string, request: IncomingMessage, response: ServerResponse) {
    try {
        let result;
        switch (`${request.method} ${request.url}`) {
            case "GET /":
                result = await loadAssets(file);
                break;
            case "GET /events": {
                response.writeHead(200, {"Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive"});
                response.write(": connected\n\n");
                const stop = watchAssets(file, () => response.write("data: changed\n\n"));
                response.on("close", stop);
                return;
            }
            case "POST /order": {
                let body = "";
                for await (const chunk of request) body += chunk;
                result = await reorderAssets(file, JSON.parse(body));
                break;
            }
            case "POST /open":
                await openAssets(file);
                result = {};
                break;
            default:
                response.writeHead(404).end();
                return;
        }
        response.writeHead(200, {"Content-Type": "application/json", "Cache-Control": "no-store"});
        response.end(JSON.stringify(result));
    } catch (error) {
        response.writeHead(400, {"Content-Type": "application/json"});
        response.end(JSON.stringify({error: String(error)}));
    }
}

export function watchAssets(file: string, onChange: () => void) {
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

async function getExchangeRate(): Promise<AssetsConfig["exchangeRate"]> {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (!exchangeRate || exchangeRateFetchedOn?.getTime() !== today.getTime()) {
        const response = await fetch("https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json");
        const { rates: [rate] } = await response.json() as { rates: { mid: number, effectiveDate: string }[] };
        exchangeRate = { eur_pln: rate.mid, date: rate.effectiveDate, source: "NBP" };
        exchangeRateFetchedOn = today;
    }
    return exchangeRate;
}