import { narratives as settings } from "../../ingestion/documents";
import { vector } from "../../ingestion/embeddings";

import type { Sql } from "../../repository/sql";
import type { NarrativeCluster, NarrativeMap } from "../../types/evidence";

const DAY = 86400000;
const ITERATIONS = 25;
const STOP_WORDS = new Set([
    "about",
    "after",
    "with",
    "from",
    "this",
    "that",
    "have",
    "will",
    "over",
    "into",
    "more",
    "than",
    "says",
    "their",
    "what",
    "when",
    "your",
    "were",
    "been",
    "could",
    "would",
    "amid",
    "year",
    "years",
    "new",
    "los",
    "las",
    "para",
    "por",
    "una",
    "que",
    "des",
    "les",
    "der",
    "die",
    "das",
    "und",
    "nach",
    "von",
    "dla",
    "jest",
    "nie",
    "się"
]);

type Document = { id: string; title: string; channel: string; url: string; feed: string; novelty: number | null; topic: string | null; score: number };
type Event = { vector: Float32Array; documents: Document[] };

export class Narratives {
    readonly database: Sql;

    constructor(database: Sql) {
        this.database = database;
    }

    read(): NarrativeMap {
        const since = new Date(Date.now() - settings.window_days * DAY).toISOString();
        const rows = this.database.getAll("documents", {}, { field: "published", from: since, to: "9999" })
            .filter(row => row.embedding).sort((a, b) => String(a.published).localeCompare(String(b.published)));
        const events = new Map<string, Event>();
        for (const row of rows) {
            const key = String(row.event_id ?? row.id);
            const document: Document = {
                id: String(row.id), title: String(row.title), channel: String(row.channel), url: String(row.url), feed: String(row.feed),
                novelty: row.novelty == null ? null : Number(row.novelty), topic: row.topic ? String(row.topic) : null, score: Number(row.topic_score ?? 0)
            };
            const event = events.get(key);
            if (event) event.documents.push(document);
            else events.set(key, { vector: Float32Array.from(vector(row.embedding), value => value / 127), documents: [document] });
        }
        const list = [...events.values()];
        const summary = { articles: rows.length, events: list.length, sources: new Set(rows.map(row => row.feed)).size, since, needed: settings.min_events };
        if (list.length < settings.min_events) return { ...summary, clusters: [], edges: [] };
        const k = Math.min(settings.clusters, Math.floor(list.length / 6));
        const { assignments, centroids } = this.cluster(list.map(event => event.vector), k, this.seeds(list, k));
        const groups = centroids.map((_, index) => list.filter((_, position) => assignments[position] === index));
        const order = groups.map((_, index) => index).filter(index => groups[index].length >= 3)
            .sort((a, b) => articles(groups[b]) - articles(groups[a]));
        const used = new Set<string>();
        const labelled = order.map(index => {
            const label = this.label(groups[index], used);
            return { index, label };
        });
        const positions = this.layout(labelled.map(item => centroids[item.index]));
        const clusters: NarrativeCluster[] = labelled.map(({ index, label }, position) => {
            const group = groups[index];
            const documents = group.flatMap(event => event.documents);
            const novelties = documents.flatMap(document => document.novelty === null ? [] : [document.novelty]);
            const centre = centroids[index];
            const closest = [...group].sort((a, b) => dot(b.vector, centre) - dot(a.vector, centre)).slice(0, 3);
            return {
                id: position, label, share: documents.length / rows.length, articles: documents.length, events: group.length,
                novelty: novelties.length ? novelties.reduce((sum, value) => sum + value, 0) / novelties.length : 0,
                x: positions[position][0], y: positions[position][1],
                headlines: closest.map(event => ({ title: event.documents[0].title, channel: event.documents[0].channel, url: event.documents[0].url }))
            };
        });
        const edges = new Set<string>();
        labelled.forEach((first, i) => {
            let best = -1;
            let nearest = -Infinity;
            labelled.forEach((second, j) => {
                const score = i === j ? -Infinity : dot(centroids[first.index], centroids[second.index]);
                if (score > nearest) {
                    nearest = score;
                    best = j;
                }
            });
            if (best >= 0) edges.add(i < best ? `${i}:${best}` : `${best}:${i}`);
        });
        return { ...summary, clusters, edges: [...edges].map(edge => edge.split(":").map(Number) as [number, number]) };
    }

    // The best-covered topics start as cluster centres, so clusters line up across languages.
    // The remaining centres start at the events furthest from those, which is where new themes show up.
    private seeds(list: Event[], k: number) {
        const members = new Map<string, Float32Array[]>();
        for (const event of list) {
            const topic = event.documents[0].topic;
            if (topic) members.set(topic, [...members.get(topic) ?? [], event.vector]);
        }
        return [...members].filter(([, vectors]) => vectors.length >= 4).sort((a, b) => b[1].length - a[1].length)
            .slice(0, Math.max(0, k - 2)).map(([, vectors]) => {
                const sum = new Float32Array(vectors[0].length);
                for (const item of vectors) for (let axis = 0; axis < sum.length; axis++) sum[axis] += item[axis];
                const length = Math.sqrt(dot(sum, sum)) || 1;
                return sum.map(value => value / length);
            });
    }

    // Spherical k-means.
    private cluster(vectors: Float32Array[], k: number, seeds: Float32Array[]) {
        const centroids = seeds.length ? seeds.map(seed => Float32Array.from(seed)) : [Float32Array.from(vectors[0])];
        while (centroids.length < k) {
            let far = 0;
            let distance = Infinity;
            vectors.forEach((item, index) => {
                const closest = Math.max(...centroids.map(centroid => dot(item, centroid)));
                if (closest < distance) {
                    distance = closest;
                    far = index;
                }
            });
            centroids.push(Float32Array.from(vectors[far]));
        }
        let assignments: number[] = [];
        for (let round = 0; round < ITERATIONS; round++) {
            assignments = vectors.map(item => {
                let best = 0;
                let nearest = -Infinity;
                centroids.forEach((centroid, index) => {
                    const score = dot(item, centroid);
                    if (score > nearest) {
                        nearest = score;
                        best = index;
                    }
                });
                return best;
            });
            centroids.forEach((centroid, index) => {
                const sum = new Float32Array(centroid.length);
                vectors.forEach((item, position) => {
                    if (assignments[position] === index) for (let axis = 0; axis < sum.length; axis++) sum[axis] += item[axis];
                });
                const length = Math.sqrt(dot(sum, sum));
                if (length) for (let axis = 0; axis < sum.length; axis++) centroid[axis] = sum[axis] / length;
            });
        }
        return { assignments, centroids };
    }

    private label(group: Event[], used: Set<string>) {
        const votes = new Map<string, number>();
        for (const document of group.flatMap(event => event.documents))
            if (document.topic) votes.set(document.topic, (votes.get(document.topic) ?? 0) + document.score);
        const covered = new Map<string, number>();
        for (const event of group) if (event.documents[0].topic) covered.set(event.documents[0].topic, (covered.get(event.documents[0].topic) ?? 0) + 1);
        const topic = [...votes].sort((a, b) => b[1] - a[1]).find(([id]) => !used.has(id) && (covered.get(id) ?? 0) >= group.length * 0.25)?.[0];
        if (topic) {
            used.add(topic);
            return settings.topics.find(item => item.id === topic)!.label;
        }
        const counts = new Map<string, number>();
        for (const event of group)
            for (const word of new Set(event.documents[0].title.toLowerCase().match(/\p{L}{4,}/gu) ?? []))
                if (!STOP_WORDS.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
        const words = [...counts].filter(([, count]) => count >= Math.max(3, group.length * 0.08))
            .sort((a, b) => b[1] - a[1]).slice(0, 2).map(([word]) => word.toUpperCase());
        const fallback = words.join(" / ") || "MIXED NEWS";
        let name = fallback;
        for (let copy = 2; used.has(name); copy++) name = `${fallback} ${copy}`;
        used.add(name);
        return name;
    }

    // Two principal axes of the cluster centres, scaled to the unit square.
    private layout(centroids: Float32Array[]) {
        const count = centroids.length;
        if (count < 3) return centroids.map((_, index) => [index / Math.max(1, count - 1), 0.5]);
        const mean = new Float32Array(centroids[0].length);
        for (const centroid of centroids) for (let axis = 0; axis < mean.length; axis++) mean[axis] += centroid[axis] / count;
        const centred = centroids.map(centroid => centroid.map((value, axis) => value - mean[axis]));
        const gram = centred.map(first => centred.map(second => dot(first, second)));
        const coordinates = centroids.map(() => [0.5, 0.5]);
        for (let component = 0; component < 2; component++) {
            let eigen = Array.from({ length: count }, (_, index) => 1 + ((index * 37) % 11) / 11);
            for (let round = 0; round < 200; round++) {
                const next = gram.map(row => row.reduce((sum, value, index) => sum + value * eigen[index], 0));
                const length = Math.sqrt(next.reduce((sum, value) => sum + value * value, 0)) || 1;
                eigen = next.map(value => value / length);
            }
            const value = Math.sqrt(Math.max(0, eigen.reduce((sum, item, row) => sum + item * gram[row].reduce((inner, entry, index) => inner + entry * eigen[index], 0), 0)));
            const axis = eigen.map(item => item * value);
            const low = Math.min(...axis);
            const high = Math.max(...axis);
            axis.forEach((item, index) => { coordinates[index][component] = high > low ? (item - low) / (high - low) : 0.5; });
            for (let row = 0; row < count; row++) for (let column = 0; column < count; column++)
                gram[row][column] -= value * value * eigen[row] * eigen[column];
        }
        return coordinates;
    }
}

function articles(group: Event[]) {
    return group.reduce((sum, event) => sum + event.documents.length, 0);
}

function dot(a: Float32Array, b: Float32Array) {
    let sum = 0;
    for (let index = 0; index < a.length; index++) sum += a[index] * b[index];
    return sum;
}
