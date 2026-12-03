import fs from "node:fs";
import { watchConfig } from "../config";
import { execFile } from "node:child_process";
import { parse, stringify } from "smol-toml";

import type { IncomingMessage, ServerResponse } from "node:http";
import type { AssetsConfig } from "../../types/assets";

let exchangeRate: AssetsConfig["exchangeRate"] | undefined;
let exchangeRateFetchedOn: Date | undefined;

export async function loadAssets(file: string): Promise<AssetsConfig> {
    const { asset = [], currencies = ["EUR", "PLN"] } = parse(fs.readFileSync(file, "utf8")) as unknown as {
        asset?: AssetsConfig["assets"];
        currencies?: string[];
    };
    return {
        assets: asset,
        currencies,
        exchangeRate: await getExchangeRate()
    };
}

export async function reorderAssets(file: string, ids: string[]): Promise<AssetsConfig> {
    const { asset: assets = [], ...config } = parse(fs.readFileSync(file, "utf8")) as unknown as {
        asset?: AssetsConfig["assets"];
        currencies?: string[]
    };
    const byId = new Map(assets.map(asset => [asset.id, asset]));
    fs.writeFileSync(file, stringify({
        ...config,
        asset: ids.map(id => byId.get(id)!)
    }).trimEnd());
    return loadAssets(file);
}

export function openAssets(file: string): Promise<void> {
    const command = process.platform === "win32" ? "rundll32.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", file] : [file];
    return new Promise((resolve, reject) => execFile(command, args, { windowsHide: true }, error => error ? reject(error) : resolve()));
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
                response.writeHead(200, {
                    "Content-Type": "text/event-stream",
                    "Cache-Control": "no-cache",
                    "Connection": "keep-alive"
                });
                response.write(": connected\n\n");
                const stop = watchConfig(file, () => response.write("data: changed\n\n"));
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
        response.writeHead(200, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        });
        response.end(JSON.stringify(result));
    } catch (error) {
        response.writeHead(400, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: String(error) }));
    }
}

async function getExchangeRate(): Promise<AssetsConfig["exchangeRate"]> {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (!exchangeRate || exchangeRateFetchedOn?.getTime() !== today.getTime()) {
        const response = await fetch("https://api.nbp.pl/api/exchangerates/tables/a/?format=json");
        const [table] = await response.json() as {
            rates: {
                code: string;
                mid: number
            }[];
            effectiveDate: string;
        }[];
        exchangeRate = {
            rates: {
                PLN: 1,
                ...Object.fromEntries(table.rates.map(rate => [rate.code, rate.mid]))
            },
            date: table.effectiveDate,
            source: "NBP"
        };
        exchangeRateFetchedOn = today;
    }
    return exchangeRate;
}