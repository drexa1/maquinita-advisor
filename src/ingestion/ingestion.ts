import { Sql } from "../repository/sql";
import path from "node:path";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { parse } from "smol-toml";
import { setTimeout as delay } from "node:timers/promises";
import { inflateRawSync } from "node:zlib";
import { MacroRadar } from "../ui/data/macro-radar";
import { MacroOutlook } from "../ui/data/macro-outlook";
import { Categories } from "../ui/data/categories";
import { Narratives } from "../ui/data/narratives";
import { Documents, feeds, narratives as narrativeSettings } from "./documents";

import type { IncomingMessage, ServerResponse } from "node:http";
import type { SourcesConfig } from "../types/sources";
import type { Region } from "../types/macro-regime";
import type { DocumentRow, EvidenceItem } from "../types/evidence";

const ALFRED_BATCH_SIZE = 450;
const AVERAGE_DAYS = 200;
const VOLATILITY_DAYS = 21;
const TRADING_DAYS = 252;
const RETRIES = 5;
const RETRIES_WHEN_UNHEALTHY = 1;
const UNHEALTHY_AFTER = 3;
const BACKOFF_START = 2000;
const BACKOFF_MAX = 20000;
const FRED_USER_AGENT = "curl/8.7.1";

const { signal, ...settings } = parse(readFileSync(path.resolve(__dirname, "../../public/config/sources.toml"), "utf8"));
const config: SourcesConfig = { ...settings, signals: signal } as unknown as SourcesConfig;
const catalogue = config.signals.map(series => ({
    ...series,
    provider: series.provider ?? "derived",
    format: series.format ?? "csv",
    headers: series.headers ?? {},
    range: series.range ?? [],
    vintage_from: series.vintage_from ?? series.from ?? config.history[series.region],
    from: series.from ?? config.history[series.region],
    inputs: series.inputs ?? []
}));
const sources = catalogue.filter(series => !series.calculation && series.provider !== "unavailable");
const calculations = catalogue.filter(series => series.calculation);

export class IngestionService {
    database: Sql;
    listeners = new Set<(sources: string[]) => void>();
    abort = new AbortController();
    timer?: ReturnType<typeof setInterval>;
    queue = Promise.resolve<unknown>(undefined);
    busy = false;
    documentsBusy = false;
    strikes = new Map<string, number>();
    documentsJob: Promise<unknown> = Promise.resolve();
    documents: Documents;
    outlook: Map<Region, MacroOutlook>;
    progress?: (message: string) => void;

    constructor(file: string, automatic = true, private readonly logs?: string, models?: string) {
        this.database = new Sql(file);
        this.documents = new Documents(this.database, models, message => this.log(message));
        this.outlook = new Map([
            ["us", new MacroOutlook(this.database)],
            ["eu", new MacroOutlook(this.database, undefined, "eu")]
        ]);
        this.database.transaction(() => {
            for (const series of catalogue) {
                const current = this.database.get("sources", { id: series.id });
                this.database.save("sources", {
                    id: series.id, name: series.name, region: series.region, category: series.category,
                    frequency: series.frequency, provider: series.provider, url: series.url ?? null,
                    history_start: current?.history_start ?? series.from
                }, ["id"]);
            }
        });
        if (automatic) {
            this.timer = setInterval(() => {
                if (!this.busy) void this.sync().catch(error => console.error("Ingestion:", error));
                if (!this.documentsBusy) void this.syncDocuments().catch(error => console.error("Ingestion:", error));
            }, 60000);
            void this.sync().catch(error => console.error("Ingestion:", error));
            void this.syncDocuments().catch(error => console.error("Ingestion:", error));
        }
    }

    list() {
        return this.database
            .getAll("sources")
            .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    }

    failed() {
        return this.list().filter(source => source.last_error !== null).map(source => String(source.id));
    }

    observations(id: string, from = "0001-01-01", to = "9999-12-31", asOf?: string): ReturnType<Sql["getAll"]> {
        if (asOf) {
            const source = catalogue.find(series => series.id === id)!;
            if (source.calculation)
                return this.calculate(source, asOf).filter(point => point.date >= from && point.date <= to);
            const versions = this.database.getAll("vintages", { source_id: id }, { field: "vintage_date", from: "0001-01-01", to: asOf });
            versions.sort((a, b) => String(a.vintage_date).localeCompare(String(b.vintage_date))
                || Number(a.origin !== "snapshot") - Number(b.origin !== "snapshot"));
            const latest = new Map(versions.map(point => [String(point.date), point]));
            const points = [...latest.values()]
                .filter(point => (!point.vintage_end || String(point.vintage_end) >= asOf) && point.status !== "deleted")
                .sort((a, b) => String(a.date).localeCompare(String(b.date)));
            if (source.vintage_calculation)
                return this.calculate({ ...source, calculation: source.vintage_calculation }, asOf, [points])
                    .filter(point => point.date >= from && point.date <= to);
            return points.filter(point => String(point.date) >= from && String(point.date) <= to);
        }
        return this.database
            .getAll("observations", { source_id: id }, { field: "date", from, to })
            .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    }

    series(id: string, from?: string, to?: string, asOf?: string) {
        return this.observations(id, from, to, asOf).map(point => ({
            ...point,
            value: point.value == null ? undefined : Number(point.value),
            status: point.status == null ? undefined : String(point.status)
        }));
    }

    status() {
        return {
            busy: this.busy,
            sources: this.list()
        };
    }

    evidenceTape(limit = 80, region: Region = "us"): EvidenceItem[] {
        const channels = new Map(narrativeSettings.topics.map(topic => [topic.id, topic.channel]));
        const columns: (keyof DocumentRow)[] = ["id", "published", "feed", "channel", "language", "title", "summary", "url", "novelty", "topic"];
        const within = { field: "feed", values: feeds.feeds.filter(feed => feed.region === region || feed.region === "global").map(feed => feed.id) };
        const rows = this.database.getLatest("documents", "published", limit, columns, within) as unknown as DocumentRow[];
        return rows.map(({ topic, ...row }) => ({ ...row, featureChannel: topic ? channels.get(topic) ?? null : null }));
    }

    narratives() {
        return new Narratives(this.database).read();
    }

    syncDocuments(options: { force?: boolean } = {}) {
        const job = this.readDocuments(options);
        this.documentsJob = job.catch(() => undefined);
        return job;
    }

    private async readDocuments(options: { force?: boolean }) {
        this.documentsBusy = true;
        try {
            const result = await this.documents.sync(options.force, this.abort.signal);
            if (result.added || result.embedded || Object.keys(result.failed).length)
                this.write(`Documents finished: ${result.added} new, ${result.embedded} embedded, ${Object.keys(result.failed).length} failed`);
            if (result.added || result.embedded) for (const listener of this.listeners) listener(["documents"]);
            return result;
        } catch (error) {
            this.write(`Error: ${error instanceof Error ? error.stack ?? error.message : error}`);
            throw error;
        } finally {
            this.documentsBusy = false;
        }
    }

    macroRadar(region: Region = "us") {
        return new MacroRadar(this.database).history(region);
    }

    categories(region: Region = "us") {
        return new Categories(this.database).read(region);
    }

    macroOutlook(model?: string, lookAhead = 3, region: Region = "us") {
        return this.outlook.get(region)!.read(model, lookAhead);
    }

    sync(options: { series?: string; from?: string; to?: string; force?: boolean } = {}) {
        const job = this.queue.then(() => this.run(options));
        this.queue = job.catch(error => this.write(`Error: ${error instanceof Error ? error.stack ?? error.message : error}`));
        return job;
    }

    onChange(listener: (sources: string[]) => void) {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    async close() {
        clearInterval(this.timer);
        this.abort.abort();
        await this.queue;
        await this.documentsJob;
        this.database.close();
    }

    async serve(request: IncomingMessage, response: ServerResponse) {
        try {
            const url = new URL(request.url!, "http://localhost");
            if (url.pathname === "/events") {
                response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
                response.write(": connected\n\n");
                const stop = this.onChange(sources => response.write(`data: ${JSON.stringify(sources)}\n\n`));
                response.on("close", stop);
                return;
            }
            let result;
            if (url.pathname === "/")
                result = this.list();
            else if (url.pathname === "/status")
                result = this.status();
            else if (url.pathname === "/macro-radar")
                result = this.macroRadar((url.searchParams.get("region")?.toLowerCase() as Region | null) ?? "us");
            else if (url.pathname === "/categories")
                result = this.categories((url.searchParams.get("region")?.toLowerCase() as Region | null) ?? "us");
            else if (url.pathname === "/evidence-tape")
                result = this.evidenceTape(Number(url.searchParams.get("limit") ?? 80), (url.searchParams.get("region")?.toLowerCase() as Region | null) ?? "us");
            else if (url.pathname === "/narratives")
                result = this.narratives();
            else if (url.pathname === "/macro-outlook")
                result = await this.macroOutlook(
                    url.searchParams.get("model") ?? undefined,
                    Number(url.searchParams.get("lookAhead") ?? 3),
                    (url.searchParams.get("region")?.toLowerCase() as Region | null) ?? "us"
                );
            else if (url.pathname.startsWith("/series/"))
                result = this.series(
                    decodeURIComponent(url.pathname.slice(8)),
                    url.searchParams.get("from") ?? undefined,
                    url.searchParams.get("to") ?? undefined,
                    url.searchParams.get("asOf") ?? undefined
                );
            else {
                response.writeHead(404).end();
                return;
            }
            response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
            response.end(JSON.stringify(result));
        } catch (error) {
            response.writeHead(500, { "Content-Type": "application/json" });
            response.end(JSON.stringify({ error: String(error) }));
        }
    }

    private async run(options: { series?: string, from?: string, to?: string, force?: boolean }) {
        const selected = this.dependencies(options.series);
        const failed: Record<string, string> = {};
        const updated: string[] = [];
        const unavailable = catalogue.filter(series => selected.has(series.id) && series.provider === "unavailable").map(series => series.id);
        const today = new Date().toISOString().slice(0, 10);
        const to = options.to ?? today;
        const total = selected.size - unavailable.length;
        let step = 0;
        this.busy = true;
        try {
            for (const source of sources.filter(source => selected.has(source.id))) {
                step++;
                if (this.abort.signal.aborted) break;
                const state = this.database.get("sources", { id: source.id })!;
                if (!options.force && !options.from && state.next_check && String(state.next_check) > new Date().toISOString())
                    continue;
                if (source.available_from && source.available_from > to)
                    continue;
                let from = options.from ?? String(state.history_start);
                if (options.from) {
                    const growth = calculations.filter(series => selected.has(series.id) && series.inputs.includes(source.id));
                    let months = 0;
                    if (growth.some(series => series.calculation === "yoy"))
                        months = 12;
                    else if (growth.some(series => series.calculation === "average_gap" || series.calculation === "realized_vol" || series.calculation === "share_above_average"))
                        months = 12;
                    else if (growth.some(series => series.calculation === "qoq"))
                        months = 3;
                    const start = new Date(from);
                    start.setUTCMonth(start.getUTCMonth() - months);
                    from = start.toISOString().slice(0, 10);
                }
                if (!options.force && !options.from && source.frequency === "daily" && state.last_success) {
                    const latest = this.observations(source.id).at(-1);
                    if (latest) {
                        const overlap = new Date(String(latest.date));
                        overlap.setUTCDate(overlap.getUTCDate() - 7);
                        from = overlap.toISOString().slice(0, 10);
                    }
                    if (String(state.last_success).slice(0, 7) !== new Date().toISOString().slice(0, 7))
                        from = String(state.history_start);
                }
                if (from > to) continue;
                this.log(`[${step}/${total}] ${source.id}: fetching observations ${from} to ${to}`);
                try {
                    const series = await this.fetchSeries(source, from, to);
                    this.replace(source.id, series, from, to);
                    this.log(`  Saved ${series.length} observations`);
                    updated.push(source.id);
                    if (source.vintage_url)
                        await this.fetchVintages(source);
                    this.log(`  Done: ${source.id}`);
                } catch (error) {
                    if (this.abort.signal.aborted) break;
                    failed[source.id] = String(error);
                    this.log(`  Failed: ${error}${error instanceof Error && error.cause ? ` (${error.cause})` : ""}`);
                    this.database.update("sources", {
                        last_error: String(error),
                        next_check: new Date(Date.now() + config.schedule.retry_minutes * 60000).toISOString()
                    }, { id: source.id });
                }
            }
            for (const series of calculations.filter(series => selected.has(series.id))) {
                step++;
                if (this.abort.signal.aborted) break;
                const state = this.database.get("sources", { id: series.id })!;
                if (!options.force && !options.from && state.last_success && !series.inputs.some(id => updated.includes(id)))
                    continue;
                this.log(`[${step}/${total}] ${series.id}: calculating`);
                const waiting = series.inputs.some(id => {
                    const input = this.database.get("sources", { id })!;
                    const availableFrom = catalogue.find(series => series.id === id)!.available_from;
                    const future = availableFrom && availableFrom > to;
                    return !future && (!input.last_success || !updated.includes(id) && (failed[id] || input.last_error));
                });
                if (waiting) {
                    failed[series.id] = "Waiting for source data";
                    this.log(`  Waiting for source data: ${series.inputs.join(", ")}`);
                    this.database.update("sources", { last_error: failed[series.id] }, { id: series.id });
                    continue;
                }
                const from = options.from ?? String(state.history_start);
                const points = this.calculate(series).filter(point => point.date >= from && point.date <= to);
                this.replace(series.id, points, from, to);
                this.log(`  Saved ${points.length} observations`);
                updated.push(series.id);
            }
            if (updated.length) {
                if (updated.some(id => catalogue.find(series => series.id === id)!.category !== "asset-price")) {
                    this.log("Updating regime forecasts");
                    await this.outlook.get("us")!.read();
                }
                for (const listener of this.listeners) listener(updated);
            }
            if (updated.length || Object.keys(failed).length)
                this.write(`Run finished: ${updated.length} updated, ${Object.keys(failed).length} failed${Object.keys(failed).length ? ` (${Object.keys(failed).join(", ")})` : ""}`);
            return { busy: false, updated, failed, unavailable };
        } finally {
            this.busy = false;
        }
    }

    private userAgent(url: URL) {
        return url.hostname.endsWith("stlouisfed.org") ? { "User-Agent": FRED_USER_AGENT } : undefined;
    }

    private log(message: string) {
        this.progress?.(message);
        this.write(message);
    }

    private write(message: string) {
        if (!this.logs) return;
        const now = new Date().toISOString();
        try {
            mkdirSync(this.logs, { recursive: true });
            appendFileSync(path.join(this.logs, `ingestion-${now.slice(0, 10)}.log`), `${now} ${message}\n`);
        } catch (error) {
            console.warn("Could not write ingestion log:", error);
        }
    }

    private dependencies(id?: string) {
        if (id && !catalogue.some(series => series.id === id))
            throw new Error(`Unknown series: ${id}`);
        const selected = new Set(id ? [id] : catalogue.map(series => series.id));
        for (const key of selected) {
            for (const input of calculations.find(series => series.id === key)?.inputs ?? []) selected.add(input);
        }
        return selected;
    }

    private calculate(series: typeof catalogue[number], asOf?: string, inputs = series.inputs.map(id => this.observations(id, undefined, undefined, asOf).filter(point => point.value !== null))) {
        const points: { date: string; value: number | null; status: string }[] = [];
        if (series.calculation === "combine") {
            const combined = new Map<string, number>();
            for (const input of inputs) for (const point of input) combined.set(String(point.date), Number(point.value));
            return [...combined].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value, status: "derived" }));
        }
        if (series.calculation === "real") {
            const policy = new Map<string, number>();
            for (const point of inputs[0]) policy.set(String(point.date).slice(0, 7), Number(point.value));
            for (const inflation of inputs[1]) {
                const rate = policy.get(String(inflation.date).slice(0, 7));
                if (rate !== undefined)
                    points.push({ date: String(inflation.date), value: rate - Number(inflation.value), status: "derived" });
            }
            return points;
        }
        if (series.calculation === "ratio") {
            const divisors = new Map(inputs[1].map(point => [String(point.date), Number(point.value)]));
            for (const point of inputs[0]) {
                const divisor = divisors.get(String(point.date));
                points.push({
                    date: String(point.date),
                    value: divisor ? Number(point.value) / divisor : null,
                    status: divisor ? "derived" : "missing input"
                });
            }
            return points;
        }
        if (series.calculation === "share_above_average") {
            const flags = inputs.map(input => {
                const above = new Map<string, number>();
                let sum = 0;
                input.forEach((point, index) => {
                    sum += Number(point.value);
                    if (index >= AVERAGE_DAYS) sum -= Number(input[index - AVERAGE_DAYS].value);
                    if (index >= AVERAGE_DAYS - 1) above.set(String(point.date), Number(Number(point.value) > sum / AVERAGE_DAYS));
                });
                return above;
            });
            const dates = [...new Set(flags.flatMap(above => [...above.keys()]))].sort();
            for (const date of dates) {
                const known = flags.map(above => above.get(date)).filter(flag => flag !== undefined);
                if (known.length >= inputs.length * 0.8)
                    points.push({ date, value: known.reduce((sum, flag) => sum + flag, 0) / known.length * 100, status: "derived" });
            }
            return points;
        }
        if (series.calculation === "average_gap" || series.calculation === "realized_vol") {
            const volatility = series.calculation === "realized_vol";
            const window = volatility ? VOLATILITY_DAYS : AVERAGE_DAYS;
            const values = inputs[0].map(point => Number(point.value));
            const moves = values.map((value, index) => index ? Math.log(value / values[index - 1]) : NaN);
            inputs[0].forEach((point, index) => {
                const start = index - window + 1;
                let value: number | null = null;
                if (start >= (volatility ? 1 : 0)) {
                    const sample = (volatility ? moves : values).slice(start, index + 1);
                    const mean = sample.reduce((sum, item) => sum + item, 0) / sample.length;
                    if (volatility) {
                        const variance = sample.reduce((sum, item) => sum + (item - mean) ** 2, 0) / (sample.length - 1);
                        value = Math.sqrt(variance * TRADING_DAYS) * 100;
                    } else
                        value = (values[index] / mean - 1) * 100;
                }
                points.push({ date: String(point.date), value, status: value === null ? "missing input" : "derived" });
            });
            return points;
        }
        const comparison = new Map(inputs[series.calculation === "difference" ? 1 : 0].map(point => [String(point.date), Number(point.value)]));
        for (const point of inputs[0]) {
            const date = String(point.date);
            const previous = new Date(date);
            if (series.calculation === "yoy")
                previous.setUTCFullYear(previous.getUTCFullYear() - 1);
            if (series.calculation === "qoq")
                previous.setUTCMonth(previous.getUTCMonth() - 3);
            const other = comparison.get(previous.toISOString().slice(0, 10));
            let value: number | null = null;
            if (other !== undefined) {
                if (series.calculation === "difference") value = Number(point.value) - other;
                else value = (Number(point.value) / other - 1) * 100;
            }
            points.push({
                date, value,
                status: other === undefined ? "missing input" : "derived"
            });
        }
        return points;
    }

    private replace(id: string, points: { date: string; value: number | null; status: string | null }[], from: string, to: string) {
        const now = new Date().toISOString();
        const dates = new Set(points.map(point => point.date));
        const removed = this.observations(id, from, to).filter(point => !dates.has(String(point.date)));
        const source = catalogue.find(series => series.id === id)!;
        const snapshot = this.database.get("vintages", { source_id: id, origin: "snapshot" });
        this.database.transaction(() => {
            for (const point of points) {
                if (point.value !== null && !Number.isFinite(point.value))
                    throw new Error(`${id}: non-numeric observation at ${point.date}`);
                const changed = this.database.save("observations", { source_id: id, ...point, fetched_at: now }, ["source_id", "date"], ["value", "status"]);
                if (!source.calculation && !source.vintage_calculation && (changed.changes || !snapshot))
                    this.database.save("vintages", {
                        source_id: id, ...point, vintage_date: now.slice(0, 10), vintage_end: null,
                        origin: "snapshot", fetched_at: now
                    }, ["source_id", "date", "vintage_date", "origin"], ["value", "status"]);
            }
            for (const point of removed) {
                this.database.delete("observations", { source_id: id, date: point.date });
                if (!source.calculation && !source.vintage_calculation)
                    this.database.save("vintages", {
                        source_id: id, date: point.date, value: null, status: "deleted",
                        vintage_date: now.slice(0, 10), vintage_end: null, origin: "snapshot", fetched_at: now
                    }, ["source_id", "date", "vintage_date", "origin"]);
            }
            const current = this.database.get("sources", { id })!;
            this.database.update("sources", {
                history_start: from < String(current.history_start) ? from : current.history_start,
                last_success: now,
                last_error: null,
                next_check: to >= now.slice(0, 10) ? new Date(Date.now() + config.schedule.interval_hours * 3600000).toISOString() : current.next_check
            }, { id });
        });
    }

    private async fetchVintages(source: typeof catalogue[number]) {
        const url = new URL(source.vintage_url!);
        if (url.hostname === "economy-finance.ec.europa.eu")
            return this.fetchAmecoVintages(source, url);
        if (source.vintage_pattern) {
            const points = new Map(this.observations(source.id).map(point => [String(point.date), point]));
            const saved = new Set(this.database.getAll("vintages", { source_id: source.id, origin: source.provider })
                .map(point => String(point.date)));
            for (let page = 1, pages = 1; page <= pages; page++) {
                url.searchParams.set("page", String(page));
                this.log(`  ${source.id}: release calendar ${page}/${pages}`);
                const html = await (await this.archiveRequest(url)).text();
                pages = Math.max(pages, ...[...html.matchAll(/page=(\d+)/g)].map(match => Number(match[1])));
                const rows = [["TIME_PERIOD", "OBS_VALUE", "VALID_FROM", "OBS_STATUS"]];
                for (const match of html.matchAll(new RegExp(source.vintage_pattern, "g"))) {
                    const { vintage, period } = match.groups!;
                    const date = new Date(`${period} UTC`).toISOString().slice(0, 10);
                    const point = points.get(date);
                    if (!point || point.value === null || date < source.vintage_from || saved.has(date)) continue;
                    rows.push([date, String(point.value), new Date(`${vintage} UTC`).toISOString().slice(0, 10), String(point.status)]);
                }
                this.saveVintages(source.id, rows, source.provider);
            }
            if (!this.database.get("vintages", { source_id: source.id, origin: source.provider }))
                throw new Error(`${source.id}: archive contains no dated releases`);
            return;
        }
        let rows: string[][];
        const origin = url.hostname === "alfred.stlouisfed.org" ? "alfred" : "ecb";
        const versions = this.database.getAll("vintages", { source_id: source.id, origin });
        if (origin === "alfred") {
            this.log(`  ${source.id}: reading ALFRED release dates`);
            const form = await (await this.archiveRequest(url)).text();
            const selection = form.match(/<select id="form_selected_vintage_dates"[\s\S]*?<\/select>/)![0];
            const previous = versions.map(point => String(point.vintage_date)).sort().at(-1);
            const dates = [...selection.matchAll(/value="(\d{4}-\d{2}-\d{2})"/g)]
                .map(match => match[1])
                .filter(date => date >= (previous ?? config.history[source.region]));
            const first = form.match(/id="form_obs_start_date"[^>]*value="([^"]+)"/)![1];
            const last = form.match(/id="form_obs_end_date"[^>]*value="([^"]+)"/)![1];
            const body = new URLSearchParams({
                "form[units]": "lin",
                "form[obs_start_date]": source.from > first ? source.from : first,
                "form[obs_end_date]": last,
                "form[file_type]": "1",
                "form[file_format]": "csv",
                "form[download_data]": ""
            });
            if (!dates.length)
                throw new Error(`${source.id}: no archived release dates`);
            rows = [];
            for (let offset = 0; offset < dates.length; offset += ALFRED_BATCH_SIZE) {
                this.log(`  ${source.id}: archive batch ${Math.floor(offset / ALFRED_BATCH_SIZE) + 1}/${Math.ceil(dates.length / ALFRED_BATCH_SIZE)}`);
                body.delete("form[selected_vintage_dates][]");
                for (const date of dates.slice(offset, offset + ALFRED_BATCH_SIZE))
                    body.append("form[selected_vintage_dates][]", date);
                const response = await this.archiveRequest(url, { method: "POST", body });
                const batch = this.parseCsv(this.unzipFile(Buffer.from(await response.arrayBuffer()), ".csv").toString("utf8"));
                rows.push(...(offset ? batch.slice(1) : batch));
            }
        } else {
            const start = new Date(source.from);
            if (source.vintage_calculation === "qoq")
                start.setUTCMonth(start.getUTCMonth() - 3);
            url.searchParams.set("includeHistory", "true");
            url.searchParams.set("format", "csvdata");
            url.searchParams.set("detail", "dataonly");
            const latest = versions.map(point => String(point.fetched_at)).sort().at(-1);
            const archived = new Set(versions.map(point => String(point.date)));
            const missing = this.observations(source.id).find(point => !archived.has(String(point.date)));
            const today = new Date().toISOString().slice(0, 10);
            const periods: string[][] = [];
            if (source.available_from && source.available_from > start.toISOString().slice(0, 10)) start.setTime(new Date(source.available_from).getTime());
            const historyStart = start.toISOString().slice(0, 10);
            if (!latest || missing) {
                const first = latest && missing ? String(missing.date) : historyStart;
                for (let year = Number(first.slice(0, 4)); year <= Number(today.slice(0, 4)); year++) {
                    const from = year === Number(first.slice(0, 4)) ? first : `${year}-01-01`;
                    const end = `${year}-12-31`;
                    periods.push([from, end < today ? end : today]);
                }
            }
            if (latest) {
                const since = new Date(latest);
                since.setUTCDate(since.getUTCDate() - 1);
                periods.push([historyStart, today, since.toISOString().slice(0, 19) + "Z"]);
            }
            for (const [from, to, updatedAfter] of periods) {
                const phase = updatedAfter ? `archive updates since ${updatedAfter}` : `archive ${from} to ${to}`;
                this.log(`  ${source.id}: ${phase}`);
                if (updatedAfter) url.searchParams.set("updatedAfter", updatedAfter);
                else url.searchParams.delete("updatedAfter");
                const range = [from, to].map(date => this.period(date, source.frequency));
                url.searchParams.set("startPeriod", range[0]);
                url.searchParams.set("endPeriod", range[1]);
                const response = await this.archiveRequest(url);
                if (response.status === 304 || response.status === 404) continue;
                const batch = this.parseCsv(await response.text());
                if (!batch.length) continue;
                this.saveVintages(source.id, batch, origin);
            }
            if (!this.database.get("vintages", { source_id: source.id, origin }))
                throw new Error(`${source.id}: archive contains no dated versions`);
            return;
        }
        this.saveVintages(source.id, rows, origin);
    }

    private async fetchAmecoVintages(source: typeof catalogue[number], url: URL) {
        const origin = "ameco";
        const html = await (await this.archiveRequest(url)).text();
        const releases = [...html.matchAll(/ecl-file__primary-meta-item">(\d{1,2} [A-Za-z]+ \d{4})<\/div>(?:(?!<\/article>)[\s\S])*?<a href="([^"]+?\.zip)"/gi)]
            .map(([, date, href]) => ({ date: new Date(`${date} UTC`).toISOString().slice(0, 10), href }));
        if (!releases.length)
            throw new Error(`${source.id}: archive contains no dated releases`);
        const saved = new Set(this.database.getAll("vintages", { source_id: source.id, origin }).map(point => point.vintage_date));
        for (const { date, href } of releases.reverse()) {
            if (saved.has(date)) continue;
            this.log(`  ${source.id}: archive release ${date}`);
            const response = await this.archiveRequest(new URL(href, url));
            const [header, ...lines] = this.unzipFile(Buffer.from(await response.arrayBuffer()), "AMECO6.TXT", "ameco6.zip").toString("utf8").split(/\r?\n/);
            const series = lines.filter(line => /^EA\d{2}\.1\.0\.0\.0\.OVGDP;/.test(line)).sort().at(-1)?.split(";");
            if (!series)
                throw new Error(`${source.id}: no euro-area potential GDP in release ${date}`);
            const rows = [["TIME_PERIOD", "OBS_VALUE", "VALID_FROM"]];
            for (const [index, year] of header.split(";").entries()) {
                const value = series[index]?.trim();
                if (/^\d{4}$/.test(year) && year >= source.vintage_from.slice(0, 4) && value && value !== "NA")
                    rows.push([year, value, date]);
            }
            if (rows.length === 1)
                throw new Error(`${source.id}: no potential GDP observations in release ${date}`);
            this.saveVintages(source.id, rows, origin);
        }
    }

    private saveVintages(id: string, rows: string[][], origin: string) {
        const header = rows.shift() ?? [];
        const dateColumn = header.indexOf(origin === "alfred" ? "period_start_date" : "TIME_PERIOD");
        const valueColumn = origin === "alfred" ? 1 : header.indexOf("OBS_VALUE");
        const vintageColumn = header.indexOf(origin === "alfred" ? "realtime_start_date" : "VALID_FROM");
        const endColumn = header.indexOf(origin === "alfred" ? "realtime_end_date" : "VALID_TO");
        const statusColumn = header.indexOf("OBS_STATUS");
        const actionColumn = header.indexOf("ACTION");
        if (dateColumn < 0 || vintageColumn < 0 || valueColumn < 0)
            throw new Error(`${id}: archive contains no dated versions`);
        const now = new Date().toISOString();
        rows.sort((a, b) => (a[vintageColumn] || a[endColumn]).localeCompare(b[vintageColumn] || b[endColumn]));
        this.database.transaction(() => {
            for (const row of rows) {
                const deleted = actionColumn >= 0 && row[actionColumn] === "Delete";
                const vintage = row[vintageColumn] || (deleted ? row[endColumn] : undefined);
                const value = deleted || row[valueColumn] === "" || row[valueColumn] === "." ? null : Number(row[valueColumn]);
                if (!vintage || (value !== null && !Number.isFinite(value)))
                    throw new Error(`${id}: invalid archived observation`);
                let end = deleted || endColumn < 0 || !row[endColumn] || row[endColumn] === "." ? null : row[endColumn].slice(0, 10);
                if (end && origin === "ecb") {
                    const expires = new Date(end);
                    expires.setUTCDate(expires.getUTCDate() - 1);
                    end = expires.toISOString().slice(0, 10);
                }
                let status = statusColumn < 0 ? null : row[statusColumn];
                if (deleted) status = "deleted";
                this.database.save("vintages", {
                    source_id: id,
                    date: this.observationDate(row[dateColumn]),
                    vintage_date: vintage.slice(0, 10),
                    vintage_end: end,
                    value, status,
                    origin, fetched_at: now
                }, ["source_id", "date", "vintage_date", "origin"], ["value", "status", "vintage_end"]);
            }
        });
    }

    // Retries HTTP 503 with exponential backoff and jitter, honouring Retry-After.
    // A host that keeps exhausting its retries gets fewer of them until it answers again, so one outage doesn't stall a whole run.
    private async fetchRetrying(url: URL, request: RequestInit, label: string, adjust: (retry: number) => void) {
        const attempt = () => fetch(url, { ...request, signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(60000)]) });
        const limit = (this.strikes.get(url.hostname) ?? 0) >= UNHEALTHY_AFTER ? RETRIES_WHEN_UNHEALTHY : RETRIES;
        let response = await attempt();
        for (let retry = 0; response.status === 503 && retry < limit; retry++) {
            await response.arrayBuffer();
            adjust(retry);
            const header = Number(response.headers.get("retry-after"));
            const base = Math.min(BACKOFF_MAX, BACKOFF_START * 2 ** retry);
            const wait = Math.min(BACKOFF_MAX, header > 0 ? header * 1000 : base * (0.8 + Math.random() * 0.4));
            this.log(`  ${label} HTTP 503: retry ${retry + 1}/${limit} in ${(wait / 1000).toFixed(1)}s`);
            await delay(wait, undefined, { signal: this.abort.signal });
            response = await attempt();
        }
        this.strikes.set(url.hostname, response.status === 503 ? (this.strikes.get(url.hostname) ?? 0) + 1 : 0);
        return response;
    }

    private async archiveRequest(url: URL, options: RequestInit = {}) {
        const request = {
            headers: url.hostname === "data-api.ecb.europa.eu" ? { Accept: "text/csv" } : this.userAgent(url),
            ...options
        };
        const response = await this.fetchRetrying(url, request, "Archive", retry => {
            if (retry === 1 && url.hostname === "data-api.ecb.europa.eu")
                url.searchParams.delete("format");
        });
        if (!response.ok && response.status !== 304 && response.status !== 404)
            throw new Error(`Archive: HTTP ${response.status}`);
        return response;
    }

    private unzipFile(buffer: Buffer, suffix: string, nested?: string): Buffer {
        const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
        for (let offset = buffer.readUInt32LE(end + 16); offset <= buffer.length - 46; offset++) {
            if (buffer.readUInt32LE(offset) !== 0x02014b50) continue;
            const nameLength = buffer.readUInt16LE(offset + 28);
            const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength).toLowerCase();
            const packed = nested && name.endsWith(nested);
            if (!packed && !name.endsWith(suffix.toLowerCase())) continue;
            const size = buffer.readUInt32LE(offset + 20);
            const local = buffer.readUInt32LE(offset + 42);
            const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
            const data = buffer.subarray(start, start + size);
            const file = buffer.readUInt16LE(offset + 10) === 0 ? data : inflateRawSync(data);
            return packed ? this.unzipFile(file, suffix) : file;
        }
        throw new Error(`Archive contains no ${suffix} file`);
    }

    private async fetchSeries(source: typeof catalogue[number], from: string, to: string) {
        const url = new URL(source.url!);
        const range = [from, to].map(date => this.period(date, source.range[2] ?? source.frequency));
        if (source.range.length) {
            url.searchParams.set(source.range[0], range[0]);
            url.searchParams.set(source.range[1], range[1]);
        }
        if (source.format === "yahoo") {
            url.searchParams.set("period1", String(Date.parse(from) / 1000));
            url.searchParams.set("period2", String(Date.parse(to) / 1000 + 86400));
        }
        const request = {
            headers: { ...this.userAgent(url), ...source.headers },
            method: source.format === "amundi" ? "POST" : "GET",
            body: source.format === "amundi" ? JSON.stringify({ fields: ["navHistory"] }) : undefined
        };
        const response = await this.fetchRetrying(url, request, source.id, retry => {
            if (source.format === "csv") {
                for (const parameter of source.range.slice(0, 2)) url.searchParams.delete(parameter);
                if (retry >= 1) url.searchParams.delete("format");
            }
        });
        if (!response.ok)
            throw new Error(`${source.id}: HTTP ${response.status}`);
        if (source.format === "amundi") {
            const [fund] = await response.json() as { navHistory: { date: string, value: number }[] }[];
            if (!fund.navHistory?.length)
                throw new Error(`${source.id}: No daily NAVs returned`);
            return fund.navHistory
                .map(point => ({ date: point.date, value: point.value, status: "nav" }))
                .filter(point => point.date >= from && point.date <= to);
        }
        if (source.format === "yahoo") {
            const data = await response.json() as {
                chart: {
                    error: { description: string } | null;
                    result: { timestamp: number[], indicators: { quote: { close: (number | null)[] }[] } }[] | null;
                };
            };
            const series = data.chart.result?.[0];
            if (data.chart.error || !series?.timestamp.length)
                throw new Error(`${source.id}: ${data.chart.error?.description ?? "No daily prices returned"}`);
            const today = new Date().toISOString().slice(0, 10);
            return series.timestamp.map((timestamp, index) => ({
                date: new Date(timestamp * 1000).toISOString().slice(0, 10),
                value: series.indicators.quote[0].close[index],
                status: "close"
            })).filter(point => point.value !== null && point.date >= from && point.date <= to && point.date < today);
        }
        if (source.format === "fusioncharts") {
            const charts = await response.json() as {
                chart: { subcaption: string };
                categories: { category: { label: string; vline?: string }[] }[];
                dataset: { seriesname: string; data: { value: string }[] }[];
            }[];
            const now = new Date().toISOString();
            const latest = new Map<string, { date: string; value: number; status: string }>();
            this.database.transaction(() => {
                for (const chart of charts) {
                    const period = this.observationDate(chart.chart.subcaption.replace(":", "-"));
                    if (period < from || period > to) continue;
                    const labels = chart.categories[0].category.filter(label => label.vline !== "true");
                    const series = chart.dataset.find(series => series.seriesname === decodeURIComponent(url.hash.slice(1)))!;
                    let year = Number(period.slice(0, 4))
                        + Math.round((Number(period.slice(5, 7)) - Number(labels[0].label.slice(0, 2))) / 12);
                    let previousMonth = Number(labels[0].label.slice(0, 2));
                    for (let index = 0; index < labels.length; index++) {
                        const month = Number(labels[index].label.slice(0, 2));
                        if (month < previousMonth) year++;
                        previousMonth = month;
                        const vintage = `${year}-${labels[index].label.replace("/", "-")}`;
                        const text = series.data[index].value;
                        if (text === "" || vintage > now.slice(0, 10)) continue;
                        const value = Number(text);
                        if (!Number.isFinite(value)) throw new Error(`${source.id}: invalid forecast at ${vintage}`);
                        this.database.save("vintages", {
                            source_id: source.id, date: period, vintage_date: vintage, vintage_end: null,
                            value, status: "nowcast", origin: source.provider, fetched_at: now
                        }, ["source_id", "date", "vintage_date", "origin"], ["value", "status"]);
                        latest.set(period, { date: period, value, status: "nowcast" });
                    }
                }
            });
            return [...latest.values()];
        }
        if (source.format === "plotly") {
            const html = await response.text();
            for (const [, json] of html.matchAll(/<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
                const chart = JSON.parse(json) as {
                    x?: { data?: { name: string; x: string[]; y: (number | null)[] }[] };
                };
                const series = chart.x?.data?.find(series => series.name === decodeURIComponent(url.hash.slice(1)));
                if (series) return series.x.map((date, index) => ({
                    date: this.observationDate(date), value: series.y[index], status: "estimate"
                })).filter(point => point.date >= from && point.date <= to);
            }
            throw new Error(`${source.id}: chart contains no matching series`);
        }
        if (source.format === "json-stat") {
            const data = await response.json() as {
                id: string[];
                size: number[];
                dimension: Record<string, { category: { index: Record<string, number> } }>;
                value: Record<string, number | null>;
                status?: Record<string, string>;
                error?: unknown;
            };
            if (data.error || data.id.at(-1) !== "time" || data.size.slice(0, -1).some(size => size !== 1))
                throw new Error(`${source.id}: query must identify exactly one time series`);
            const dates = Object.entries(data.dimension.time.category.index).sort((a, b) => a[1] - b[1]);
            return dates.filter(([, index]) => Object.hasOwn(data.value, index)).map(([date, index]) => ({
                date: this.observationDate(date),
                value: data.value[index],
                status: data.status?.[index] ?? null
            })).filter(point => point.date >= from && point.date <= to);
        }
        const rows = this.parseCsv(await response.text());
        const header = rows.shift()!;
        const dateColumn = Math.max(header.indexOf("TIME_PERIOD"), header.indexOf("observation_date"));
        const valueColumn = header.includes("OBS_VALUE") ? header.indexOf("OBS_VALUE") : 1;
        const statusColumn = header.indexOf("OBS_STATUS");
        if (dateColumn < 0 || valueColumn < 0)
            throw new Error(`${source.id}: unexpected CSV columns`);
        return rows.filter(row => row[dateColumn]).map(row => ({
            date: this.observationDate(row[dateColumn]),
            value: row[valueColumn] === "" || row[valueColumn] === "." ? null : Number(row[valueColumn]),
            status: statusColumn < 0 ? null : row[statusColumn]
        })).filter(point => point.date >= from && point.date <= to);
    }

    private period(date: string, frequency: string) {
        switch (frequency) {
            case "daily": return date;
            case "annual": return date.slice(0, 4);
            case "quarterly": return `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
            default: return date.slice(0, 7);
        }
    }

    private observationDate(period: string) {
        if (/^\d{4}-Q\d$/.test(period)) {
            const month = (Number(period.at(-1)) - 1) * 3 + 1;
            return `${period.slice(0, 4)}-${String(month).padStart(2, "0")}-01`;
        }
        if (period.length === 4) return `${period}-01-01`;
        if (period.length === 7) return `${period}-01`;
        return period;
    }

    private parseCsv(text: string) {
        const rows: string[][] = [];
        let row: string[] = [];
        let cell: string[] = [];
        let quoted = false;
        for (let index = 0; index < text.length; index++) {
            const character = text[index];
            if (character === '"' && quoted && text[index + 1] === '"') {
                cell.push('"');
                index++;
            } else if (character === '"')
                quoted = !quoted;
            else if (character === "," && !quoted) {
                row.push(cell.join(""));
                cell = [];
            } else if ((character === "\n" || character === "\r") && !quoted) {
                if (character === "\r" && text[index + 1] === "\n")
                    index++;
                row.push(cell.join(""));
                if (row.some(value => value !== ""))
                    rows.push(row);
                row = [];
                cell = [];
            } else
                cell.push(character);
        }
        if (cell.length || row.length)
            rows.push([...row, cell.join("")]);
        return rows;
    }
}
