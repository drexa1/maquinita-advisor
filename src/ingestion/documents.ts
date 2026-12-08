import path from "node:path";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parse } from "smol-toml";
import { XMLParser } from "fast-xml-parser";
import { Embedder, similarity, vector } from "./embeddings";

import type { Sql } from "../repository/sql";
import type { Feed, FeedsConfig, NarrativesConfig } from "../types/evidence";

const USER_AGENT = "Mozilla/5.0 (compatible; maquinita-advisor)";
const EMBED_LIMIT = 800;
const MAX_ITEMS_PER_FEED = 100;
const DAY = 86400000;

const { feed, ...feedSettings } = parse(readFileSync(path.resolve(__dirname, "../../public/config/feeds.toml"), "utf8"));
const { topic, ...narrativeSettings } = parse(readFileSync(path.resolve(__dirname, "../../public/config/narratives.toml"), "utf8"));
export const feeds = { ...feedSettings, feeds: feed } as unknown as FeedsConfig;
export const narratives = { ...narrativeSettings, topics: topic } as unknown as NarrativesConfig;

type Item = { id: string; published: string; title: string; summary: string; url: string };
type Known = { id: string; published: number; vector: Int8Array; eventId: string };

export class Documents {
    private readonly embedder: Embedder;

    constructor(private readonly database: Sql, models: string | undefined, private readonly log: (message: string) => void) {
        this.embedder = new Embedder(narratives.model, models, log);
    }

    async sync(force = false, signal?: AbortSignal) {
        const failed: Record<string, string> = {};
        let added = 0;
        const now = new Date();
        for (const source of feeds.feeds) {
            if (signal?.aborted) break;
            const state = this.database.get("feeds", { id: source.id });
            if (!force && state?.next_check && String(state.next_check) > now.toISOString()) continue;
            try {
                const items = await this.read(source, signal);
                const saved = this.store(source, items, now);
                added += saved;
                this.log(`${source.id}: ${items.length} items, ${saved} new`);
                this.database.save("feeds", {
                    id: source.id, name: source.name, url: source.url, last_success: now.toISOString(),
                    next_check: new Date(now.getTime() + feeds.interval_minutes * 60000).toISOString(), last_error: null
                }, ["id"]);
            } catch (error) {
                if (signal?.aborted) break;
                failed[source.id] = String(error);
                this.log(`${source.id}: failed: ${error}${error instanceof Error && error.cause ? ` (${error.cause})` : ""}`);
                this.database.save("feeds", {
                    id: source.id, name: source.name, url: source.url, last_success: state?.last_success ?? null,
                    next_check: new Date(now.getTime() + 15 * 60000).toISOString(), last_error: String(error)
                }, ["id"]);
            }
        }
        let embedded = 0;
        try {
            embedded = await this.embed();
        } catch (error) {
            failed.embeddings = String(error);
            this.log(`Embeddings failed: ${error}${error instanceof Error && error.cause ? ` (${error.cause})` : ""}`);
        }
        this.prune(now);
        return { added, embedded, failed };
    }

    private async read(source: Feed, signal?: AbortSignal) {
        const response = await fetch(source.url, {
            headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" },
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
            redirect: "follow"
        });
        if (!response.ok) throw new Error(`${source.id}: HTTP ${response.status}`);
        const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text" }).parse(await response.text());
        const root = parsed.rss?.channel ?? parsed["rdf:RDF"] ?? parsed.feed;
        if (!root) throw new Error(`${source.id}: not an RSS or Atom feed`);
        const entries: Record<string, unknown>[] = [root.item, root.entry].flat().filter(Boolean);
        const items: Item[] = [];
        for (const entry of entries.slice(0, MAX_ITEMS_PER_FEED)) {
            const url = link(entry);
            const title = text(entry.title);
            if (!url || !title) continue;
            const date = new Date(text(entry.pubDate ?? entry["dc:date"] ?? entry.published ?? entry.updated ?? entry["dcterms:modified"]));
            items.push({
                id: createHash("sha1").update(url).digest("hex").slice(0, 16),
                published: (Number.isNaN(date.getTime()) ? new Date() : date).toISOString(),
                title: title.slice(0, 300),
                summary: text(entry.description ?? entry.summary ?? entry["content:encoded"] ?? entry.content).slice(0, 400),
                url
            });
        }
        return items;
    }

    private store(source: Feed, items: Item[], now: Date) {
        const oldest = new Date(now.getTime() - feeds.retention_days * DAY).toISOString();
        let added = 0;
        this.database.transaction(() => {
            this.database.save("feeds", { id: source.id, name: source.name, url: source.url }, ["id"], ["name", "url"]);
            for (const item of items) {
                if (item.published < oldest || this.database.get("documents", { id: item.id })) continue;
                this.database.save("documents", {
                    ...item, feed: source.id, channel: source.channel, language: source.language, fetched_at: now.toISOString()
                }, ["id"]);
                added++;
            }
        });
        return added;
    }

    private async embed() {
        const pending = this.database.getAll("documents").filter(row => !row.embedding)
            .sort((a, b) => String(b.published).localeCompare(String(a.published))).slice(0, EMBED_LIMIT);
        if (!pending.length) return 0;
        this.log(`Embedding ${pending.length} documents`);
        const vectors = await this.embedder.embed(pending.map(row => `${row.title}. ${row.summary}`.slice(0, 500)));
        const topics = await this.embedder.embed(narratives.topics.map(item => item.description));
        const known = this.known();
        const done = new Set(known.map(item => item.id));
        const batch = pending.map((row, index) => ({ row, vector: vectors[index] }))
            .sort((a, b) => String(a.row.published).localeCompare(String(b.row.published)));
        this.database.transaction(() => {
            for (const { row, vector: current } of batch) {
                const published = Date.parse(String(row.published));
                let nearest = -1;
                let closest: Known | undefined;
                for (const other of known) {
                    if (other.id === row.id || other.published > published || published - other.published > narratives.novelty_days * DAY) continue;
                    const score = similarity(current, other.vector);
                    if (score > nearest) {
                        nearest = score;
                        closest = other;
                    }
                }
                const span = narratives.duplicate_threshold - narratives.novelty_floor;
                const novelty = nearest < 0 ? 1 : Math.min(1, Math.max(0, (narratives.duplicate_threshold - nearest) / span));
                const repeat = closest && nearest >= narratives.duplicate_threshold && published - closest.published <= narratives.duplicate_hours * 3600000;
                const eventId = repeat ? closest!.eventId : String(row.id);
                let topicIndex = -1;
                let topicScore = -1;
                topics.forEach((anchor, index) => {
                    const score = similarity(current, anchor);
                    if (score > topicScore) {
                        topicScore = score;
                        topicIndex = index;
                    }
                });
                this.database.update("documents", {
                    embedding: new Uint8Array(current.buffer, current.byteOffset, current.byteLength),
                    novelty: Math.round(novelty * 100) / 100, event_id: eventId,
                    topic: topicScore >= narratives.topic_threshold ? narratives.topics[topicIndex].id : null,
                    topic_score: Math.round(topicScore * 100) / 100
                }, { id: row.id });
                if (!done.has(String(row.id))) known.push({ id: String(row.id), published, vector: current, eventId });
            }
        });
        return batch.length;
    }

    private known() {
        const from = new Date(Date.now() - (narratives.novelty_days + 1) * DAY).toISOString();
        return this.database.getAll("documents", {}, { field: "published", from, to: "9999" })
            .filter(row => row.embedding).map(row => ({
                id: String(row.id), published: Date.parse(String(row.published)),
                vector: vector(row.embedding), eventId: String(row.event_id ?? row.id)
            } satisfies Known));
    }

    private prune(now: Date) {
        const oldest = new Date(now.getTime() - feeds.retention_days * DAY).toISOString();
        this.database.transaction(() => {
            for (const row of this.database.getAll("documents", {}, { field: "published", from: "0", to: oldest }))
                this.database.delete("documents", { id: row.id });
        });
    }
}

function text(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value === "object") return text((value as Record<string, unknown>)["#text"]);
    return String(value).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/\s+/g, " ").trim();
}

function link(entry: Record<string, unknown>) {
    const value = entry.link;
    if (typeof value === "string") return value.trim();
    const links = [value].flat().filter(Boolean) as Record<string, string>[];
    const best = links.find(item => !item["@_rel"] || item["@_rel"] === "alternate") ?? links[0];
    return best?.["@_href"] ?? (best ? text(best) : undefined);
}